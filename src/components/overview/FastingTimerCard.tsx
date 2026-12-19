import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Clock, Moon, Pencil, Play, Square } from 'lucide-react';
import type { FastingPlanHours, FastingState } from '../../types/app';
import { calculateFastingProgress, formatDurationClock } from '../../utils/progress';

interface FastingTimerCardProps {
  fasting: FastingState;
  onStartFasting: () => void;
  onStopFasting: (completed: boolean) => void;
  onChangePlan: (planHours: FastingPlanHours) => void;
  onUpdateStartedAt?: (startedAtMs: number) => void;
  onToggleRamadanMode?: (enabled: boolean) => void;
}

const PLAN_OPTIONS: Array<{ hours: FastingPlanHours; label: string }> = [
  { hours: 14, label: '14:10' },
  { hours: 16, label: '16:8' },
  { hours: 18, label: '18:6' },
];

function toTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildTimestampFromTimeInput(hhmm: string, referenceNowMs: number): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  const candidate = new Date(referenceNowMs);
  candidate.setHours(hours, minutes, 0, 0);
  if (candidate.getTime() > referenceNowMs) {
    candidate.setDate(candidate.getDate() - 1);
  }
  return candidate.getTime();
}

export function FastingTimerCard({
  fasting,
  onStartFasting,
  onStopFasting,
  onChangePlan,
  onUpdateStartedAt,
  onToggleRamadanMode,
}: FastingTimerCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editingStart, setEditingStart] = useState(false);
  const [startTimeDraft, setStartTimeDraft] = useState('04:30');
  const isRamadan = Boolean(fasting.ramadanMode);

  useEffect(() => {
    if (!fasting.isActive) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [fasting.isActive]);

  const progress = calculateFastingProgress(fasting, nowMs);

  const ringSize = 68;
  const stroke = 6;
  const radius = (ringSize - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress.percent / 100);

  const endTimeLabel = progress.targetEndMs
    ? new Intl.DateTimeFormat('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(progress.targetEndMs))
    : null;

  return (
    <motion.section
      initial={{ opacity: 0, y: 10, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      data-testid="fasting-timer-card"
      aria-label="Aralıklı oruç sayacı"
      className="surface-group p-4 sm:p-5 flex flex-col gap-4"
    >
      {/* Header + Spring-Animated Plan Switcher */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 relative"
            style={{
              backgroundColor: 'var(--color-plan-soft)',
              color: 'var(--color-plan)',
            }}
          >
            <Clock className="w-4.5 h-4.5" strokeWidth={2.1} />
            {fasting.isActive ? (
              <span
                className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--color-budget)] ring-2 ring-[var(--bg-card)]"
              />
            ) : null}
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[16px] leading-[20px] font-bold text-[var(--text-primary)] truncate">
              {isRamadan ? 'Ramazan orucu' : 'Aralıklı oruç'}
            </h2>
            <p className="text-[12px] leading-[16px] text-[var(--text-secondary)] truncate">
              {isRamadan
                ? fasting.isActive
                  ? 'İftar vaktine kadar sayaç aktif'
                  : "Sahur'da başlat, İftar'da bitir"
                : progress.phaseLabel}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Oruç düzeni"
          className="flex items-center p-0.5 rounded-[10px] bg-[var(--bg-well)] shrink-0"
        >
          {PLAN_OPTIONS.map((opt) => {
            const active = fasting.planHours === opt.hours;
            return (
              <button
                key={opt.hours}
                type="button"
                onClick={() => onChangePlan(opt.hours)}
                aria-pressed={active}
                className={`focus-ring relative px-2.5 py-1 rounded-[8px] text-[12px] leading-[16px] font-semibold cursor-pointer tabular-nums transition-colors ${
                  active
                    ? 'bg-[var(--segment-thumb-bg)] shadow-[var(--segment-thumb-shadow)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Ring + Live Clock + Tactile CTA */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="relative w-[68px] h-[68px] shrink-0 flex items-center justify-center">
            <svg viewBox={`0 0 ${ringSize} ${ringSize}`} className="w-full h-full" aria-hidden="true">
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke="var(--bg-subtle)"
                strokeWidth={stroke}
              />
              <motion.circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke={progress.isComplete ? 'var(--color-budget)' : 'var(--color-plan)'}
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset: dashOffset }}
                transition={{ type: 'spring', stiffness: 90, damping: 20 }}
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
            </svg>
            <span className="absolute font-display text-[14px] leading-[16px] font-bold text-[var(--text-primary)] tabular-nums">
              %{progress.percent}
            </span>
          </div>

          <div className="min-w-0 tabular-nums">
            <div className="text-[12px] leading-[16px] font-medium text-[var(--text-secondary)]">
              {fasting.isActive
                ? progress.isComplete
                  ? 'Geçen süre'
                  : 'Kalan süre'
                : 'Hedef süre'}
            </div>
            <div
              data-testid="fasting-clock"
              className="font-display text-[26px] leading-[30px] font-extrabold tracking-[-0.03em] text-[var(--text-primary)]"
            >
              {fasting.isActive
                ? formatDurationClock(
                    progress.isComplete ? progress.elapsedSec : progress.remainingSec
                  )
                : `${fasting.planHours}:00:00`}
            </div>
            <div className="text-[12px] leading-[16px] text-[var(--text-secondary)]">
              {fasting.isActive && endTimeLabel
                ? `${isRamadan ? 'Hedef iftar' : 'Hedef bitiş'}: ${endTimeLabel}`
                : fasting.completedCount > 0
                  ? `${fasting.completedCount} oruç tamamlandı`
                  : isRamadan
                    ? 'İftar / Sahur düzenine göre takip et'
                    : 'İsteğe bağlı, dilediğinde başlat'}
            </div>
          </div>
        </div>

        {fasting.isActive ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            data-testid="stop-fasting-btn"
            onClick={() => onStopFasting(progress.isComplete)}
            className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-[12px] inline-flex items-center gap-1.5 text-[14px] font-semibold shrink-0 cursor-pointer"
            style={{
              color: progress.isComplete ? 'var(--color-budget)' : 'var(--color-error)',
            }}
          >
            {progress.isComplete ? (
              <Check className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <Square className="w-3.5 h-3.5" strokeWidth={2.2} aria-hidden="true" />
            )}
            <span>{progress.isComplete ? 'Tamamla' : 'Bitir'}</span>
          </motion.button>
        ) : (
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            data-testid="start-fasting-btn"
            onClick={onStartFasting}
            className="btn-primary-ios focus-ring min-h-[44px] px-4 rounded-[12px] inline-flex items-center gap-1.5 text-[14px] font-semibold shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" strokeWidth={2} aria-hidden="true" />
            <span>Başlat</span>
          </motion.button>
        )}
      </div>

      {/* Inline Start Time Editor (when active) + Ramazan (İftar/Sahur) Mode Toggle */}
      {(fasting.isActive && onUpdateStartedAt) || onToggleRamadanMode ? (
        <div className="pt-3 border-t border-[var(--border-line)] flex flex-col gap-2.5">
          {fasting.isActive && onUpdateStartedAt ? (
            editingStart ? (
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="fasting-start-time-input"
                  className="text-[13px] font-medium text-[var(--text-secondary)]"
                >
                  {isRamadan ? 'Sahur / başlangıç:' : 'Başlangıç saati:'}
                </label>
                <input
                  id="fasting-start-time-input"
                  data-testid="fasting-start-time-input"
                  type="time"
                  value={startTimeDraft}
                  onChange={(e) => setStartTimeDraft(e.target.value)}
                  className="h-[44px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[14px] font-semibold text-[var(--text-primary)] tabular-nums focus-ring"
                />
                <button
                  type="button"
                  data-testid="save-fasting-start-btn"
                  onClick={() => {
                    const nextMs = buildTimestampFromTimeInput(startTimeDraft, Date.now());
                    if (nextMs !== null) {
                      onUpdateStartedAt(nextMs);
                    }
                    setEditingStart(false);
                  }}
                  className="pressable focus-ring min-h-[44px] px-3.5 rounded-[10px] bg-[var(--accent)] text-white text-[13px] font-semibold cursor-pointer"
                >
                  Kaydet
                </button>
                <button
                  type="button"
                  onClick={() => setEditingStart(false)}
                  className="pressable focus-ring min-h-[44px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] text-[13px] font-medium cursor-pointer"
                >
                  Vazgeç
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="edit-fasting-start-btn"
                onClick={() => {
                  setStartTimeDraft(toTimeInputValue(fasting.startedAt ?? Date.now()));
                  setEditingStart(true);
                }}
                className="pressable focus-ring self-start min-h-[44px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={2} aria-hidden="true" />
                <span>Başlangıç saatini düzenle</span>
              </button>
            )
          ) : null}

          {onToggleRamadanMode ? (
            <button
              type="button"
              role="switch"
              aria-checked={isRamadan}
              data-testid="ramadan-mode-toggle"
              onClick={() => onToggleRamadanMode(!isRamadan)}
              className="focus-ring min-h-[44px] px-3 rounded-[12px] bg-[var(--bg-subtle)]/70 flex items-center justify-between gap-3 cursor-pointer w-full"
            >
              <span className="inline-flex items-center gap-2 text-[13.5px] font-medium text-[var(--text-primary)]">
                <Moon
                  className="w-4 h-4 shrink-0"
                  strokeWidth={2}
                  style={{ color: isRamadan ? 'var(--color-plan)' : 'var(--text-secondary)' }}
                  aria-hidden="true"
                />
                <span>Ramazan (İftar / Sahur) modu</span>
              </span>
              <span
                aria-hidden="true"
                className={`w-[44px] h-[26px] rounded-full p-[2px] transition-colors flex items-center shrink-0 ${
                  isRamadan ? 'bg-[var(--color-plan)] justify-end' : 'bg-[var(--border-line)] justify-start'
                }`}
              >
                <span className="w-[22px] h-[22px] rounded-full bg-white shadow-sm block" />
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
    </motion.section>
  );
}
