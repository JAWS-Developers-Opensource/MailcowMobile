import type { CalendarEvent, EventDraft } from '../types';
import { changeEventData, createEventData, expandCalendar, parseTasks, saveTask, seriesFields } from '../utils/calendar';
import { eventDays, monthGrid } from '../utils/dates';
import { plannedReminders } from '../services/reminders';

const email = 'alex@example.test';
const range = { startMs: Date.parse('2026-03-01'), endMs: Date.parse('2026-04-15') };
const wrap = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', ...lines, 'END:VCALENDAR'].join('\r\n');
const event = (...lines: string[]) => ['BEGIN:VEVENT', 'UID:weekly', ...lines, 'END:VEVENT'].join('\r\n');
const series = event(
  'SUMMARY:Standup',
  'DTSTART;TZID=America/New_York:20260301T090000',
  'DURATION:PT1H',
  'RRULE:FREQ=WEEKLY;COUNT=5',
  'EXDATE;TZID=America/New_York:20260315T090000',
  'X-CUSTOM:untouched',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'TRIGGER:-PT15M',
  'END:VALARM',
);
const expand = (data: string) => expandCalendar(data, email, range);

describe('events', () => {
  it('expands a series across a DST change and applies exceptions', () => {
    const rows = expand(
      wrap(
        series,
        event('RECURRENCE-ID;TZID=America/New_York:20260322T090000', 'DTSTART:20260323T150000Z', 'SUMMARY:Moved'),
        event('RECURRENCE-ID;TZID=America/New_York:20260329T090000', 'STATUS:CANCELLED'),
      ),
    );
    expect(rows.map((r) => [r.title, new Date(r.startMs).toISOString()])).toEqual([
      ['Standup', '2026-03-01T14:00:00.000Z'],
      ['Standup', '2026-03-08T13:00:00.000Z'],
      ['Moved', '2026-03-23T15:00:00.000Z'],
    ]);
    expect(rows[1].alarms[0].triggerMs).toBe(rows[1].startMs - 900_000);
  });

  it('edits one occurrence without touching the rest of the resource', () => {
    const first = expand(wrap(series))[1];
    const draft: EventDraft = { title: 'Special,\nRésumé', allDay: false, start: '2026-03-08T15:00:00Z', end: '2026-03-08T16:00:00Z' };
    const changed = changeEventData(wrap(series), first.uid, email, { kind: 'edit', recurrenceId: first.recurrenceId, draft })!;
    expect(changed.match(/X-CUSTOM:untouched/g)).toHaveLength(2);
    expect(expand(changed).map((r) => r.title)).toEqual(['Standup', 'Special,\nRésumé', 'Standup', 'Standup']);
    expect(changeEventData(changed, first.uid, email, { kind: 'remove' })).toBeNull();
  });

  it('exposes the series start for editing the whole series', () => {
    expect(new Date(seriesFields(wrap(series), 'weekly').startMs).toISOString()).toBe('2026-03-01T14:00:00.000Z');
  });

  it('keeps all-day ends exclusive', () => {
    const data = createEventData({ title: 'Holiday', allDay: true, start: '2026-03-10', end: '2026-03-12' }, 'h');
    expect(data).toContain('DTEND;VALUE=DATE:20260312');
    const [row] = expand(data);
    expect(eventDays(row.startMs, row.endMs)).toEqual(['2026-03-10', '2026-03-11']);
  });

  it('lets only the organizer change an invitation, but attendees respond', () => {
    const data = wrap(
      event('SUMMARY:Invite', 'DTSTART:20260310T100000Z', 'DTEND:20260310T110000Z', 'ORGANIZER:mailto:boss@example.test', `ATTENDEE:mailto:${email}`),
    );
    expect(() => changeEventData(data, 'weekly', email, { kind: 'remove' })).toThrow(/organizer/);
    const replied = changeEventData(data, 'weekly', email, { kind: 'respond', participation: 'ACCEPTED' })!;
    expect(expand(replied)[0].participation).toBe('ACCEPTED');
  });

  it('plans reminders from alarms or the default lead time', () => {
    const now = 1_000_000;
    const base = { title: 'a', startMs: now + 3_600_000, allDay: false, participation: '', alarms: [] };
    const planned = plannedReminders(
      [
        base,
        { ...base, title: 'b', alarms: [{ id: '1', triggerMs: now + 5 }, { id: '2', triggerMs: now - 5 }] },
        { ...base, title: 'c', participation: 'DECLINED' },
      ] as CalendarEvent[],
      15,
      now,
    );
    expect(planned.map((r) => [r.title, r.triggerMs - now])).toEqual([['b', 5], ['a', 2_700_000]]);
  });
});

describe('tasks', () => {
  it('creates a task and preserves unknown properties when editing', () => {
    const data = saveTask({ title: 'Buy; milk', dueDate: '2026-04-01', priority: 'high', status: 'needs-action' }, 't1');
    expect(parseTasks(data)[0]).toEqual({
      uid: 't1',
      title: 'Buy; milk',
      description: undefined,
      dueDate: '2026-04-01',
      priority: 'high',
      status: 'needs-action',
    });
    const custom = data.replace('END:VTODO', 'X-KEEP:1\r\nEND:VTODO');
    const { uid: _uid, ...fields } = parseTasks(custom)[0];
    const done = saveTask({ ...fields, status: 'completed' }, 't1', custom);
    expect(done).toContain('X-KEEP:1');
    expect(done).toMatch(/COMPLETED:\d{8}T\d{6}Z/);
    expect(saveTask({ ...fields, status: 'needs-action' }, 't1', done)).not.toMatch(/^COMPLETED/m);
  });
});

it('lays out Monday-first months', () => {
  const grid = monthGrid(new Date(2026, 2, 15));
  expect(grid).toHaveLength(42);
  expect(grid[0].getDay()).toBe(1);
  expect(grid.filter((d) => d.getMonth() === 2)).toHaveLength(31);
});
