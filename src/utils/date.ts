const TURKISH_DAYS_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const TURKISH_MONTHS_LONG = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Formats a Date into local YYYY-MM-DD without using toISOString()
 * so late-night entries never shift to the wrong day.
 */
export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  return `${y}-${m}-${d}`;
}

export function parseLocalDateKey(dateKey: string): Date {
  const [yStr, mStr, dStr] = dateKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function toLocalMonthKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

export function addDaysLocal(dateKey: string, deltaDays: number): string {
  const base = parseLocalDateKey(dateKey);
  base.setDate(base.getDate() + deltaDays);
  return toLocalDateKey(base);
}

export function getDaysInMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

/**
 * Returns remaining days in the month of `dateKey`, inclusive of `dateKey`.
 * Always returns at least 1.
 */
export function getRemainingDaysInMonth(dateKey: string): number {
  const [yStr, mStr, dStr] = dateKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const totalDays = getDaysInMonth(y, m);
  return Math.max(1, totalDays - d + 1);
}

export function formatTurkishDateLabel(dateKey: string, todayKey: string = toLocalDateKey()): string {
  if (dateKey === todayKey) {
    const dt = parseLocalDateKey(dateKey);
    return `Bugün, ${dt.getDate()} ${TURKISH_MONTHS_LONG[dt.getMonth()]}`;
  }
  const yesterdayKey = addDaysLocal(todayKey, -1);
  if (dateKey === yesterdayKey) {
    const dt = parseLocalDateKey(dateKey);
    return `Dün, ${dt.getDate()} ${TURKISH_MONTHS_LONG[dt.getMonth()]}`;
  }
  const tomorrowKey = addDaysLocal(todayKey, 1);
  if (dateKey === tomorrowKey) {
    const dt = parseLocalDateKey(dateKey);
    return `Yarın, ${dt.getDate()} ${TURKISH_MONTHS_LONG[dt.getMonth()]}`;
  }
  const dt = parseLocalDateKey(dateKey);
  return `${dt.getDate()} ${TURKISH_MONTHS_LONG[dt.getMonth()]} ${TURKISH_DAYS_SHORT[dt.getDay()]}`;
}

export function formatMonthTitle(dateKey: string): string {
  const dt = parseLocalDateKey(dateKey);
  return `${TURKISH_MONTHS_LONG[dt.getMonth()]} ${dt.getFullYear()}`;
}

export function getShortDayInfo(dateKey: string): { dayShort: string; dayNum: number } {
  const dt = parseLocalDateKey(dateKey);
  return {
    dayShort: TURKISH_DAYS_SHORT[dt.getDay()],
    dayNum: dt.getDate(),
  };
}

export function getSurroundingDays(centerDateKey: string, before: number = 4, after: number = 2): string[] {
  const result: string[] = [];
  for (let i = -before; i <= after; i += 1) {
    result.push(addDaysLocal(centerDateKey, i));
  }
  return result;
}
