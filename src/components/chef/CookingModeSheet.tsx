import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Utensils,
} from 'lucide-react';
import type { ChatRecipeSuggestion } from '../../types/app';
import { formatInt } from '../../utils/format';
import { extractStepDurations } from '../../utils/cookingTimers';
import { BottomSheet } from '../ui/BottomSheet';

interface CookingModeSheetProps {
  recipe: ChatRecipeSuggestion | null;
  onClose: () => void;
  onCompleteMeal: (recipe: ChatRecipeSuggestion) => void;
}

const TIMER_PRESETS_MIN = [3, 5, 10, 15];

function createAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    return new AudioCtx();
  } catch {
    return null;
  }
}

function playKitchenBellChime(existingCtx?: AudioContext | null) {
  try {
    const ctx =
      existingCtx && existingCtx.state !== 'closed'
        ? existingCtx
        : createAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    const ring = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };

    ring(880, now, 0.35);
    ring(1174.66, now + 0.22, 0.55);
  } catch {
    // Ignore audio context restriction errors
  }
}

function formatTimerMMSS(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CookingModeSheet({
  recipe,
  onClose,
  onCompleteMeal,
}: CookingModeSheetProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [checkedPrep, setCheckedPrep] = useState<Record<string, boolean>>({});
  const [timerSeconds, setTimerSeconds] = useState(300);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerFinished, setTimerFinished] = useState(false);
  const prevRecipeIdRef = useRef<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const isOpen = Boolean(recipe);

  const ensureAudioContext = () => {
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = createAudioContext();
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // Ignore audio context initialization restrictions
    }
  };

  const closeAudioContext = () => {
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  };

  // Keep screen awake while cooking mode is open; re-acquire when returning to foreground
  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const releaseWakeLock = async () => {
      const current = wakeLockRef.current;
      wakeLockRef.current = null;
      if (current && !current.released) {
        try {
          await current.release();
        } catch {
          // Ignore release failures
        }
      }
    };

    const requestWakeLock = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || !navigator.wakeLock) {
        return;
      }
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
      } catch {
        // Ignore permission or power-saving rejections
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      } else {
        void releaseWakeLock();
      }
    };

    void requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void releaseWakeLock();
    };
  }, [isOpen]);

  // Close AudioContext whenever the sheet closes or unmounts
  useEffect(() => {
    if (!isOpen) {
      closeAudioContext();
    }
    return () => {
      closeAudioContext();
    };
  }, [isOpen]);

  const steps = useMemo(() => {
    if (!recipe) return [];
    if (recipe.steps.length > 0) return recipe.steps;
    return [
      `${recipe.name} için malzemeleri tezgâha hazırla ve doğrama işlemlerini tamamla.`,
      `Orta ateşte yaklaşık ${Math.max(5, Math.round(recipe.prepMinutes * 0.6))} dakika pişir.`,
      `Sıcaklığını ve baharat dengesini kontrol edip tabağa al.`,
    ];
  }, [recipe]);

  // Reset state whenever a new recipe opens
  useEffect(() => {
    if (!recipe) return;
    if (prevRecipeIdRef.current !== recipe.id) {
      prevRecipeIdRef.current = recipe.id;
      setStepIdx(0);
      setCheckedPrep({});
      const defaultSec = Math.max(180, Math.min(900, Math.round((recipe.prepMinutes || 10) * 30)));
      setTimerSeconds(defaultSec);
      setTimerRunning(false);
      setTimerFinished(false);
    }
  }, [recipe]);

  // Kitchen countdown timer interval
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          setTimerFinished(true);
          playKitchenBellChime(audioCtxRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  if (!recipe) return null;

  const safeStepIdx = Math.min(stepIdx, Math.max(0, steps.length - 1));
  const currentStep = steps[safeStepIdx] ?? '';
  const stepTimers = extractStepDurations(currentStep);
  const progressPct =
    steps.length > 0 ? Math.round(((safeStepIdx + 1) / steps.length) * 100) : 100;

  return (
    <BottomSheet
      open={Boolean(recipe)}
      onClose={() => {
        setTimerRunning(false);
        onClose();
      }}
      title={recipe.name}
      subtitle={`${recipe.prepMinutes} dk · ${formatInt(recipe.calories)} kcal · ${formatInt(recipe.protein)} g protein`}
      footer={
        <button
          type="button"
          data-testid="cooking-complete-meal-btn"
          onClick={() => {
            setTimerRunning(false);
            onCompleteMeal(recipe);
            onClose();
          }}
          className="btn-primary-ios pressable focus-ring min-h-[50px] w-full rounded-[16px] text-[15px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Utensils className="w-4.5 h-4.5" strokeWidth={2.2} />
          <span>Pişirdim, öğüne ekle</span>
        </button>
      }
    >
      <div data-testid="cooking-mode-sheet" className="flex flex-col gap-4 pb-1">
        {/* Step Progress Strip */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[13px] font-semibold text-[var(--text-secondary)] tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)]">
              <ChefHat className="w-4 h-4 text-[var(--accent)]" strokeWidth={2.2} />
              Adım {safeStepIdx + 1} / {steps.length}
            </span>
            <span>%{progressPct}</span>
          </div>
          <div className="h-[6px] w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${progressPct}%`,
                backgroundColor: 'var(--accent)',
              }}
            />
          </div>
        </div>

        {/* Active Step Card (Large legible kitchen text) */}
        <div className="ios-card p-4.5 flex flex-col gap-4">
          <p
            data-testid="cooking-step-text"
            className="text-[16px] leading-[24px] font-medium text-[var(--text-primary)] min-h-[72px]"
          >
            {currentStep}
          </p>

          {stepTimers.length > 0 ? (
            <div className="flex flex-wrap gap-2" aria-label="Adım süresi kısayolları">
              {stepTimers.map((t) => (
                <button
                  key={`${t.seconds}-${t.label}`}
                  type="button"
                  data-testid="step-timer-chip"
                  onClick={() => {
                    ensureAudioContext();
                    setTimerFinished(false);
                    setTimerSeconds(t.seconds);
                    setTimerRunning(true);
                  }}
                  className="pressable focus-ring min-h-[44px] px-3.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer tabular-nums"
                >
                  <Timer className="w-4 h-4 shrink-0" strokeWidth={2.1} aria-hidden="true" />
                  <span>{t.label} başlat</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={safeStepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              className="btn-secondary-ios pressable focus-ring min-h-[48px] px-3 rounded-[14px] text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" strokeWidth={2.2} />
              <span>Önceki</span>
            </button>

            <button
              type="button"
              disabled={safeStepIdx >= steps.length - 1}
              onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              className="btn-secondary-ios pressable focus-ring min-h-[48px] px-3 rounded-[14px] text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <span>Sonraki</span>
              <ChevronRight className="w-4 h-4" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* Built-in Kitchen Timer */}
        <div className="ios-card p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Timer className="w-4 h-4 text-[var(--color-carb-text)]" strokeWidth={2.2} />
              <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                Mutfak zamanlayıcısı
              </span>
            </div>
            {timerFinished ? (
              <span className="text-[12.5px] font-semibold text-[var(--cobalt)]">
                Süre doldu!
              </span>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-3">
            <span
              data-testid="cooking-timer-display"
              className="font-display text-[30px] leading-[34px] font-bold tracking-tight text-[var(--text-primary)] tabular-nums"
            >
              {formatTimerMMSS(timerSeconds)}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTimerFinished(false);
                  setTimerSeconds((s) => s + 60);
                }}
                className="btn-secondary-ios pressable focus-ring min-h-[44px] px-3 rounded-[12px] text-[13px] font-semibold cursor-pointer tabular-nums"
              >
                +1 dk
              </button>

              <button
                type="button"
                data-testid="cooking-timer-toggle"
                onClick={() => {
                  setTimerFinished(false);
                  if (!timerRunning) {
                    ensureAudioContext();
                  }
                  if (timerSeconds === 0) setTimerSeconds(300);
                  setTimerRunning((r) => !r);
                }}
                className="pressable focus-ring min-h-[44px] px-3.5 rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent-text)] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {timerRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5" strokeWidth={2.3} />
                    <span>Duraklat</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" strokeWidth={2.3} />
                    <span>Başlat</span>
                  </>
                )}
              </button>

              <button
                type="button"
                aria-label="Zamanlayıcıyı sıfırla"
                onClick={() => {
                  setTimerRunning(false);
                  setTimerFinished(false);
                  setTimerSeconds(300);
                }}
                className="btn-secondary-ios pressable focus-ring w-[44px] h-[44px] rounded-[12px] flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {TIMER_PRESETS_MIN.map((min) => (
              <button
                key={min}
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setTimerFinished(false);
                  setTimerSeconds(min * 60);
                }}
                className="flex-1 min-h-[44px] rounded-[10px] bg-[var(--bg-subtle)] text-[12px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1 cursor-pointer tabular-nums transition-colors"
              >
                <Clock className="w-3 h-3 opacity-70" strokeWidth={2} />
                <span>{min} dk</span>
              </button>
            ))}
          </div>
        </div>

        {recipe.summary ? (
          <p className="text-[13.5px] leading-[19px] text-[var(--text-secondary)] px-0.5">
            {recipe.summary}
          </p>
        ) : null}

        {/* Full Ingredients / Prep Checklist */}
        {(() => {
          const checklistItems =
            recipe.ingredients && recipe.ingredients.length > 0
              ? recipe.ingredients
              : recipe.missingIngredients;
          if (checklistItems.length === 0) return null;
          const missingSet = new Set(
            recipe.missingIngredients.map((m) => m.toLocaleLowerCase('tr-TR'))
          );
          return (
            <div className="ios-card p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                  Malzemeler ({checklistItems.length})
                </span>
                <span className="text-[12px] text-[var(--text-secondary)]">
                  Hazırladıklarına dokun
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                {checklistItems.map((ing) => {
                  const done = Boolean(checkedPrep[ing]);
                  const isMissing = missingSet.has(ing.toLocaleLowerCase('tr-TR'));
                  return (
                    <button
                      key={ing}
                      type="button"
                      onClick={() =>
                        setCheckedPrep((prev) => ({ ...prev, [ing]: !prev[ing] }))
                      }
                      className={`min-h-[44px] px-3 py-2 rounded-[11px] text-[13px] font-medium flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                        done
                          ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt)] line-through'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Check
                          className={`w-3.5 h-3.5 shrink-0 ${done ? 'opacity-100' : 'opacity-40'}`}
                          strokeWidth={2.2}
                        />
                        <span className="truncate">{ing}</span>
                      </span>
                      {isMissing && !done ? (
                        <span className="text-[12px] font-semibold text-[var(--color-carb-text)] shrink-0">
                          Eksik
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>
    </BottomSheet>
  );
}
