/**
 * Tactile Haptic & Subtle Synthesized WebAudio Feedback Engine
 * Respects per-user persisted hapticsEnabled & soundEnabled preferences.
 */
export type FeedbackKind =
  | 'tap'
  | 'nav'
  | 'success'
  | 'water'
  | 'sheet_open'
  | 'sheet_close'
  | 'toggle'
  | 'delete';

interface FeedbackConfig {
  hapticsEnabled: boolean;
  soundEnabled: boolean;
}

let currentConfig: FeedbackConfig = {
  hapticsEnabled: true,
  soundEnabled: true,
};

let sharedAudioCtx: AudioContext | null = null;

export function setFeedbackConfig(next: Partial<FeedbackConfig>) {
  currentConfig = {
    hapticsEnabled:
      typeof next.hapticsEnabled === 'boolean'
        ? next.hapticsEnabled
        : currentConfig.hapticsEnabled,
    soundEnabled:
      typeof next.soundEnabled === 'boolean'
        ? next.soundEnabled
        : currentConfig.soundEnabled,
  };
}

export function getFeedbackConfig(): FeedbackConfig {
  return currentConfig;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playTone(
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
  delaySec = 0
) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, freqEnd),
        now + durationSec
      );
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // Ignore blocked audio before user gesture
  }
}

export function triggerFeedback(kind: FeedbackKind) {
  if (currentConfig.hapticsEnabled && typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      const patterns: Record<FeedbackKind, number | number[]> = {
        tap: 8,
        nav: 10,
        toggle: 12,
        sheet_open: 10,
        sheet_close: 8,
        water: [10, 25, 14],
        success: [12, 32, 18],
        delete: [18, 24, 10],
      };
      navigator.vibrate(patterns[kind]);
    } catch {
      // Ignore unsupported vibrate
    }
  }

  if (!currentConfig.soundEnabled) return;

  switch (kind) {
    case 'tap':
      playTone(620, 520, 0.045, 0.025, 'sine');
      break;
    case 'nav':
      playTone(540, 680, 0.055, 0.028, 'sine');
      break;
    case 'toggle':
      playTone(480, 740, 0.065, 0.032, 'triangle');
      break;
    case 'sheet_open':
      playTone(320, 560, 0.09, 0.024, 'sine');
      break;
    case 'sheet_close':
      playTone(440, 260, 0.085, 0.022, 'sine');
      break;
    case 'water':
      playTone(520, 880, 0.08, 0.036, 'sine', 0);
      playTone(880, 1240, 0.09, 0.028, 'sine', 0.055);
      break;
    case 'success':
      playTone(523.25, 523.25, 0.09, 0.032, 'sine', 0);
      playTone(659.25, 659.25, 0.11, 0.034, 'sine', 0.065);
      playTone(783.99, 783.99, 0.14, 0.03, 'sine', 0.13);
      break;
    case 'delete':
      playTone(320, 180, 0.09, 0.032, 'triangle');
      break;
  }
}
