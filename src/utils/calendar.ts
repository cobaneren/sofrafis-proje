import type { CalendarEvent } from '../types/app.ts';
import { addDaysLocal, parseLocalDateKey } from './date.ts';

/**
 * Returns the 7 local YYYY-MM-DD keys (Monday -> Sunday) for the week containing `dateKey`.
 */
export function getWeekDatesForDate(dateKey: string): string[] {
  const dt = parseLocalDateKey(dateKey);
  const offsetFromMonday = (dt.getDay() + 6) % 7;
  const mondayKey = addDaysLocal(dateKey, -offsetFromMonday);
  return Array.from({ length: 7 }, (_, i) => addDaysLocal(mondayKey, i));
}

export function parseTimeToMinutes(time?: string): number | null {
  if (!time) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function snapMinutesToInterval(
  totalMinutes: number,
  interval: number = 30,
  minMinutes: number = 0,
  maxMinutes: number = 23 * 60 + 30
): number {
  const snapped = Math.round(totalMinutes / interval) * interval;
  return Math.max(minMinutes, Math.min(maxMinutes, snapped));
}

export function getEventDurationMinutes(ev: Pick<CalendarEvent, 'time' | 'endTime'>): number {
  const start = parseTimeToMinutes(ev.time);
  const end = parseTimeToMinutes(ev.endTime);
  if (start !== null && end !== null && end > start) {
    return Math.max(30, end - start);
  }
  return 60;
}

export function addMinutesToTime(startTime: string, durationMinutes: number): string {
  const start = parseTimeToMinutes(startTime);
  if (start === null) return startTime;
  return formatMinutesToTime(Math.min(23 * 60 + 59, start + Math.max(15, durationMinutes)));
}

export function sortDayCalendarEvents(
  events: CalendarEvent[],
  dateKey: string
): CalendarEvent[] {
  return events
    .filter((e) => e.date === dateKey)
    .sort((a, b) => {
      const aAllDay = Boolean(a.allDay || !a.time);
      const bAllDay = Boolean(b.allDay || !b.time);
      if (aAllDay !== bAllDay) return aAllDay ? -1 : 1;
      const timeA = a.time?.trim() || '99:99';
      const timeB = b.time?.trim() || '99:99';
      if (timeA !== timeB) return timeA.localeCompare(timeB);
      const orderDiff = (a.order ?? 0) - (b.order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return a.createdAt - b.createdAt;
    });
}

export function getNextCalendarEventOrder(
  events: CalendarEvent[],
  dateKey: string
): number {
  let maxOrder = -1;
  for (const ev of events) {
    if (ev.date === dateKey && typeof ev.order === 'number' && ev.order > maxOrder) {
      maxOrder = ev.order;
    }
  }
  return maxOrder + 1;
}

/**
 * Moves a calendar event to `targetDate` (and optional `targetIndex` within that day),
 * or optionally updates its start time while preserving duration (for Google Calendar drag-and-drop).
 */
export function moveCalendarEventInList(
  events: CalendarEvent[],
  eventId: string,
  targetDate: string,
  targetIndex?: number,
  nextStartTime?: string | null
): CalendarEvent[] {
  const targetEvent = events.find((e) => e.id === eventId);
  if (!targetEvent) return events;

  const sourceDate = targetEvent.date;
  const isSameDay = sourceDate === targetDate;

  const sourceDayEvents = sortDayCalendarEvents(
    events.filter((e) => e.id !== eventId),
    sourceDate
  ).map((ev, idx) => ({ ...ev, order: idx }));

  const baseTargetList = isSameDay
    ? sourceDayEvents
    : sortDayCalendarEvents(
        events.filter((e) => e.id !== eventId),
        targetDate
      );

  const clampedIndex =
    typeof targetIndex === 'number'
      ? Math.max(0, Math.min(baseTargetList.length, targetIndex))
      : baseTargetList.length;

  let nextTime = targetEvent.time;
  let nextEndTime = targetEvent.endTime;
  let nextAllDay = targetEvent.allDay;

  if (nextStartTime === null) {
    nextTime = undefined;
    nextEndTime = undefined;
    nextAllDay = true;
  } else if (typeof nextStartTime === 'string' && parseTimeToMinutes(nextStartTime) !== null) {
    const duration = getEventDurationMinutes(targetEvent);
    nextTime = nextStartTime;
    nextEndTime = addMinutesToTime(nextStartTime, duration);
    nextAllDay = false;
  }

  const movedEvent: CalendarEvent = {
    ...targetEvent,
    date: targetDate,
    time: nextTime,
    endTime: nextEndTime,
    allDay: nextAllDay,
    order: clampedIndex,
  };

  const nextTargetList = [...baseTargetList];
  nextTargetList.splice(clampedIndex, 0, movedEvent);
  const indexedTargetList = nextTargetList.map((ev, idx) => ({
    ...ev,
    order: idx,
  }));

  const unaffected = events.filter(
    (e) => e.id !== eventId && e.date !== sourceDate && e.date !== targetDate
  );

  if (isSameDay) {
    return [...unaffected, ...indexedTargetList];
  }
  return [...unaffected, ...sourceDayEvents, ...indexedTargetList];
}
