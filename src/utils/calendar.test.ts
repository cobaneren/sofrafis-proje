import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CalendarEvent } from '../types/app';
import {
  addMinutesToTime,
  formatMinutesToTime,
  getEventDurationMinutes,
  getNextCalendarEventOrder,
  getWeekDatesForDate,
  moveCalendarEventInList,
  parseTimeToMinutes,
  snapMinutesToInterval,
  sortDayCalendarEvents,
} from './calendar';

function makeEvent(
  id: string,
  date: string,
  order: number,
  overrides: Partial<CalendarEvent> = {}
): CalendarEvent {
  return {
    id,
    date,
    title: `Etkinlik ${id}`,
    category: 'genel',
    order,
    createdAt: 1700000000000 + order,
    ...overrides,
  };
}

describe('calendar helpers', () => {
  it('builds a Monday-to-Sunday week strip around any date', () => {
    const week = getWeekDatesForDate('2026-12-15');
    assert.deepEqual(week, [
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
  });

  it('parses, formats, snaps, and preserves event durations accurately', () => {
    assert.equal(parseTimeToMinutes('09:30'), 570);
    assert.equal(formatMinutesToTime(570), '09:30');
    assert.equal(snapMinutesToInterval(584, 30), 570);
    assert.equal(snapMinutesToInterval(586, 30), 600);
    assert.equal(addMinutesToTime('14:30', 90), '16:00');
    assert.equal(
      getEventDurationMinutes({ time: '09:30', endTime: '11:00' }),
      90
    );
  });

  it('moves an event across days and reschedules time while preserving duration', () => {
    const events: CalendarEvent[] = [
      makeEvent('a', '2026-12-15', 0, { time: '09:30', endTime: '11:00' }),
      makeEvent('b', '2026-12-15', 1, { time: '14:00', endTime: '15:00' }),
      makeEvent('c', '2026-12-16', 0, { time: '10:00', endTime: '11:00' }),
    ];

    const updated = moveCalendarEventInList(
      events,
      'a',
      '2026-12-16',
      undefined,
      '15:00'
    );
    const tue = sortDayCalendarEvents(updated, '2026-12-15');
    const wed = sortDayCalendarEvents(updated, '2026-12-16');

    assert.deepEqual(
      tue.map((e) => e.id),
      ['b']
    );
    assert.deepEqual(
      wed.map((e) => [e.id, e.time, e.endTime]),
      [
        ['c', '10:00', '11:00'],
        ['a', '15:00', '16:30'],
      ]
    );
  });

  it('sorts all-day events before timed events chronologically', () => {
    const events: CalendarEvent[] = [
      makeEvent('late', '2026-12-15', 0, { time: '18:00' }),
      makeEvent('early', '2026-12-15', 1, { time: '08:30' }),
      makeEvent('all', '2026-12-15', 2, { allDay: true }),
    ];

    const ordered = sortDayCalendarEvents(events, '2026-12-15');
    assert.deepEqual(
      ordered.map((e) => e.id),
      ['all', 'early', 'late']
    );
  });

  it('computes next order index per date', () => {
    const events: CalendarEvent[] = [
      makeEvent('a', '2026-12-15', 0),
      makeEvent('b', '2026-12-15', 4),
    ];
    assert.equal(getNextCalendarEventOrder(events, '2026-12-15'), 5);
    assert.equal(getNextCalendarEventOrder(events, '2026-12-18'), 0);
  });
});
