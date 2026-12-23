import { expandCalendar } from '../utils/calendar';
import { CONTACT_KINDS, mergePhoneContact, newPhoneContact, toPhoneContact, type ContactRow } from '../utils/phoneContacts';
import { durationSeconds, mergePhoneEvent, newPhoneEvent, toPhoneEvent } from '../utils/phoneEvents';

const ZONE = 'Europe/Zurich';
const ME = 'me@example.test';
const ics = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:test', ...lines, 'END:VCALENDAR'].join('\r\n');
const WEEKLY = ics(
  'BEGIN:VEVENT', 'UID:w1', 'DTSTAMP:20260101T000000Z', 'DTSTART;TZID=Europe/Zurich:20260105T090000', 'DTEND;TZID=Europe/Zurich:20260105T100000',
  'RRULE:FREQ=WEEKLY;COUNT=30', 'EXDATE;TZID=Europe/Zurich:20260112T090000', 'SUMMARY:Team', 'X-KEEP;X-P=1:yes',
  'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:x', 'TRIGGER:-PT10M', 'END:VALARM', 'BEGIN:VALARM', 'ACTION:EMAIL', 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:w1', 'DTSTAMP:20260101T000000Z', 'RECURRENCE-ID;TZID=Europe/Zurich:20260119T090000', 'DTSTART;TZID=Europe/Zurich:20260119T140000',
  'DTEND;TZID=Europe/Zurich:20260119T150000', 'SUMMARY:Team (moved)', 'END:VEVENT',
);
const occurrences = (data: string) =>
  expandCalendar(data, ME, { startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2027, 0, 1) }).map((o) => [new Date(o.startMs).toISOString(), o.title]);
const read = (data: string) => toPhoneEvent(data, ME, ZONE);
const merge = (data: string, phone: ReturnType<typeof read>) => mergePhoneEvent(data, ME, phone, ZONE);

describe('events on the phone', () => {
  it('describes a series with its exceptions the way Android expects', () => {
    const event = read(WEEKLY);
    expect(event.columns).toMatchObject({
      title: 'Team', dtstart: Date.UTC(2026, 0, 5, 8), dtend: null, duration: 'PT3600S', eventTimezone: ZONE, allDay: 0,
      rrule: 'FREQ=WEEKLY;COUNT=30', exdate: '20260112T080000Z',
    });
    expect(event.reminders).toEqual([10]);
    expect(event.exceptions).toMatchObject([
      { originalInstanceTime: Date.UTC(2026, 0, 19, 8), columns: { title: 'Team (moved)', dtstart: Date.UTC(2026, 0, 19, 13), dtend: Date.UTC(2026, 0, 19, 14), duration: null } },
    ]);
  });

  it('sends nothing when nothing was changed', () => {
    const allDay = ics('BEGIN:VEVENT', 'UID:a', 'DTSTART;VALUE=DATE:20260301', 'RRULE:FREQ=YEARLY;UNTIL=20300301', 'SUMMARY:Day', 'END:VEVENT');
    const floating = ics('BEGIN:VEVENT', 'UID:f', 'DTSTART:20260301T080000', 'DURATION:PT30M', 'END:VEVENT');
    const custom = ics(
      'BEGIN:VTIMEZONE', 'TZID:/x.org/2026/Europe/Berlin', 'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'END:STANDARD', 'END:VTIMEZONE',
      'BEGIN:VEVENT', 'UID:c', 'DTSTART;TZID=/x.org/2026/Europe/Berlin:20260301T080000', 'DURATION:PT30M', 'END:VEVENT');
    for (const data of [WEEKLY, allDay, floating, custom]) expect(merge(data, read(data))).toBe(data);
    expect(read(allDay).columns).toMatchObject({ dtstart: Date.UTC(2026, 2, 1), duration: 'P1D', eventTimezone: 'UTC', allDay: 1 });
    expect(read(custom).columns.eventTimezone).toBe('Europe/Berlin');
  });

  it('changes only the edited fields', () => {
    const phone = read(WEEKLY);
    phone.columns.title = 'Team call';
    phone.reminders = [30];
    const data = merge(WEEKLY, phone);
    expect(data).toContain('X-KEEP;X-P=1:yes');
    expect(data).toContain('ACTION:EMAIL');
    expect(data).toContain('DTSTART;TZID=Europe/Zurich:20260105T090000');
    expect(data).toContain('Team (moved)');
    expect(read(data)).toMatchObject({ reminders: [30], columns: { title: 'Team call' } });
    expect(read(data).exceptions).toHaveLength(1);
  });

  it('moves a series and keeps its wall-clock time across daylight saving', () => {
    const phone = read(WEEKLY);
    phone.columns.dtstart += 3_600_000;
    phone.columns.duration = 'P1800S';
    const starts = occurrences(merge(WEEKLY, phone)).map(([start]) => start);
    expect(starts[0]).toBe('2026-01-05T09:00:00.000Z');
    expect(starts).toContain('2026-07-06T08:00:00.000Z');
    expect(durationSeconds('P1DT2H')).toBe(93_600);
  });

  it('changes and cancels single occurrences', () => {
    const phone = read(WEEKLY);
    const only = (day: number, changes: object) => ({
      ...phone, exceptions: undefined, reminders: [10], originalInstanceTime: Date.UTC(2026, 0, day, 8),
      columns: { ...phone.columns, rrule: null, exdate: null, duration: null, dtstart: Date.UTC(2026, 0, day, 8), dtend: Date.UTC(2026, 0, day, 9), ...changes },
    });
    phone.exceptions.push(only(26, { title: 'Special' }), { ...only(5, { eventStatus: 2 }) });
    const list = occurrences(merge(WEEKLY, phone));
    expect(list).toContainEqual(['2026-01-26T08:00:00.000Z', 'Special']);
    expect(list).toContainEqual(['2026-01-19T13:00:00.000Z', 'Team (moved)']);
    expect(list.map(([start]) => start)).not.toContain('2026-01-05T08:00:00.000Z');
    expect(list).toHaveLength(28);
  });

  it('answers an invitation but does not alter what the organizer decides', () => {
    const invitation = ics('BEGIN:VEVENT', 'UID:i', 'DTSTART:20260301T080000Z', 'DURATION:PT1H', 'SUMMARY:Review', 'ORGANIZER:mailto:boss@example.test',
      'ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:me@example.test', 'END:VEVENT');
    const phone = read(invitation);
    expect(phone.columns.selfAttendeeStatus).toBe(3);
    phone.columns.title = 'Mine';
    expect(merge(invitation, phone)).toBe(invitation);
    phone.columns.selfAttendeeStatus = 1;
    const data = merge(invitation, phone);
    expect(data).toContain('PARTSTAT=ACCEPTED');
    expect(data).toContain('SUMMARY:Review');
  });

  it('creates events, also with a repeat rule and without a title', () => {
    const created = read(WEEKLY);
    created.exceptions = [];
    expect(occurrences(newPhoneEvent(created, 'n1', ME, ZONE))).toHaveLength(29);
    created.columns = { ...created.columns, title: '', allDay: 1, dtstart: Date.UTC(2026, 4, 1), dtend: Date.UTC(2026, 4, 3), duration: null, rrule: null, exdate: null, eventTimezone: 'UTC' };
    const data = newPhoneEvent(created, 'n2', ME, ZONE);
    expect(data).toContain('DTSTART;VALUE=DATE:20260501');
    expect(data).toContain('DTEND;VALUE=DATE:20260503');
    expect(data).not.toContain('SUMMARY');
  });
});

const CARD = ['BEGIN:VCARD', 'VERSION:3.0', 'UID:c1', 'N:Rossi;Anna;;Dr.;', 'FN:Dr. Anna Rossi', 'TEL;TYPE=CELL;X-A=1:+41 79 000 00 01', 'TEL;TYPE=WORK:+41 44 000 00 02',
  'EMAIL;TYPE=HOME:anna@example.test', 'ORG:Example;Sales', 'ADR;TYPE=WORK:;;Main St 1;Zurich;;8000;Switzerland', 'BDAY:1990-02-03', 'X-KEEP:yes',
  'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRg==', 'END:VCARD'].join('\r\n');
const stored = (data: string) => toPhoneContact(data).filter((row) => CONTACT_KINDS.includes(row.mimetype));
const row = (rows: ContactRow[], kind: string) => rows.filter((r) => r.mimetype.endsWith(`/${kind}`));

describe('contacts on the phone', () => {
  it('describes every field and the photo', () => {
    const rows = toPhoneContact(CARD);
    expect(row(rows, 'name')).toMatchObject([{ data1: 'Dr. Anna Rossi', data2: 'Anna', data3: 'Rossi', data4: 'Dr.' }]);
    expect(row(rows, 'phone_v2')).toMatchObject([{ data1: '+41 79 000 00 01', data2: 2 }, { data1: '+41 44 000 00 02', data2: 3 }]);
    expect(row(rows, 'postal-address_v2')).toMatchObject([{ data4: 'Main St 1', data7: 'Zurich', data9: '8000', data10: 'Switzerland', data2: 2 }]);
    expect(row(rows, 'contact_event')).toMatchObject([{ data1: '1990-02-03', data2: 3 }]);
    expect(row(rows, 'photo')).toMatchObject([{ data15: { base64: '/9j/4AAQSkZJRg==' } }]);
  });

  it('sends nothing when nothing was changed, and otherwise keeps the rest', () => {
    const rows = stored(CARD);
    expect(mergePhoneContact(CARD, rows)).toBe(CARD);
    row(rows, 'phone_v2')[1].data1 = '+41 44 999';
    rows.push({ mimetype: 'vnd.android.cursor.item/email_v2', data1: 'work@example.test', data2: 2 });
    const data = mergePhoneContact(CARD, rows);
    for (const kept of ['X-KEEP:yes', 'X-A=1', 'PHOTO', 'ORG:Example;Sales', 'FN:Dr. Anna Rossi']) expect(data).toContain(kept);
    expect(row(stored(data), 'contact_event')).toMatchObject([{ data1: '1990-02-03' }]);
    expect(data).not.toContain('000 00 02');
    expect(row(stored(data), 'phone_v2').map((r) => r.data1)).toEqual(['+41 79 000 00 01', '+41 44 999']);
    expect(row(stored(data), 'email_v2')).toMatchObject([{ data1: 'anna@example.test', data2: 1 }, { data1: 'work@example.test', data2: 2 }]);
  });

  it('renames, removes fields and creates contacts that read back the same', () => {
    const rows = stored(CARD).filter((r) => !/contact_event|organization/.test(r.mimetype));
    Object.assign(row(rows, 'name')[0], { data1: 'Anna Bianchi', data3: 'Bianchi', data4: '' });
    const data = mergePhoneContact(CARD, rows);
    expect(data).toContain('N:Bianchi;Anna;;;');
    expect(data).not.toContain('BDAY');
    expect(stored(newPhoneContact(stored(CARD), 'new'))).toEqual(stored(CARD));
    const yearless = stored(CARD);
    row(yearless, 'contact_event')[0].data1 = '--02-03';
    expect(row(stored(newPhoneContact(yearless, 'new')), 'contact_event')[0].data1).toBe('--02-03');
  });
});
