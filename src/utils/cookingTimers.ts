export interface StepTimerSuggestion {
  label: string;
  seconds: number;
}

const TR_DURATION_RE =
  /(\d+(?:[.,]\d+)?)\s*(?:[-–]\s*(\d+(?:[.,]\d+)?))?\s*(saat|dk\.?|dakika|sn\.?|saniye)\b/gi;

/**
 * Parses Turkish cooking durations (e.g. "6 dakika", "10-12 dk", "30 saniye", "1,5 saat")
 * out of a recipe step string so CookingModeSheet can offer 1-tap timer chips.
 */
export function extractStepDurations(stepText: string): StepTimerSuggestion[] {
  if (!stepText || !stepText.trim()) return [];

  const found: StepTimerSuggestion[] = [];
  const seenSeconds = new Set<number>();

  let match: RegExpExecArray | null;
  TR_DURATION_RE.lastIndex = 0;

  while ((match = TR_DURATION_RE.exec(stepText)) !== null) {
    const firstVal = Number((match[1] ?? '').replace(',', '.'));
    const secondVal = match[2] ? Number(match[2].replace(',', '.')) : null;
    const rawUnit = (match[3] ?? '').toLocaleLowerCase('tr-TR');

    if (!Number.isFinite(firstVal) || firstVal <= 0) continue;

    // For ranges like "8-10 dakika", pick the midpoint rounded cleanly
    const chosenVal =
      secondVal !== null && Number.isFinite(secondVal) && secondVal >= firstVal
        ? Math.round(((firstVal + secondVal) / 2) * 10) / 10
        : firstVal;

    let seconds = 0;
    let label = '';

    if (rawUnit.startsWith('saat')) {
      seconds = Math.round(chosenVal * 3600);
      label =
        chosenVal === Math.floor(chosenVal)
          ? `${chosenVal} saat`
          : `${String(chosenVal).replace('.', ',')} saat`;
    } else if (rawUnit.startsWith('sn') || rawUnit.startsWith('saniye')) {
      seconds = Math.round(chosenVal);
      label = `${Math.round(chosenVal)} sn`;
    } else {
      seconds = Math.round(chosenVal * 60);
      label =
        chosenVal === Math.floor(chosenVal)
          ? `${chosenVal} dk`
          : `${String(chosenVal).replace('.', ',')} dk`;
    }

    // Clamp sane kitchen range (5s to 4h) and dedupe
    if (seconds < 5 || seconds > 4 * 3600 || seenSeconds.has(seconds)) continue;
    seenSeconds.add(seconds);
    found.push({ label, seconds });

    if (found.length >= 3) break;
  }

  return found;
}
