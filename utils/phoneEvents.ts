/**
 * Calendar events as Android stores them, and back. Changes made in the phone's calendar app are
 * applied to the server's copy field by field, so everything Android does not know survives.
 */

import ICAL from 'ical.js';
import {
  createEventData, detached, emailOf, eventForEdit, instant, intlZone, parseCalendar, prop, recurrenceKey, scopedAttendee, stamp,
  timeFromInput, type Component, type Event, type Time, type Zone,
} from './calendar';

/** Column names of CalendarContract.Events. */
export interface PhoneEventColumns {
  title: string;
  description: string;
  eventLocation: string;
  dtstart: number;
  dtend: number | null;
  duration: string | null;
  eventTimezone: string;
  eventEndTimezone: string | null;
  allDay: number;
  rrule: string | null;
  rdate: string | null;
  exdate: string | null;
  eventStatus: number | null;
  availability: number;
  accessLevel: number;
  organizer: string | null;
  selfAttendeeStatus: number;
}
export type PhoneAttendee = { attendeeName: string; attendeeEmail: string; attendeeRelationship: number; attendeeType: number; attendeeStatus: number };
export interface PhoneEvent {
  columns: PhoneEventColumns;
  /** Minutes before the start. */
  reminders: number[];
  attendees: PhoneAttendee[];
}
export interface PhoneException extends PhoneEvent {
  originalInstanceTime: number;
}
export interface PhoneEventSet extends PhoneEvent {
  exceptions: PhoneException[];
}

const DAY = 86_400_000;
const CANCELED = 2;
const EVENT_STATUS: Record<string, number> = { TENTATIVE: 0, CONFIRMED: 1, CANCELLED: CANCELED };
const ACCESS: Record<string, number> = { CONFIDENTIAL: 1, PRIVATE: 2, PUBLIC: 3 };
const PARTSTAT: Record<string, number> = { ACCEPTED: 1, DECLINED: 2, 'NEEDS-ACTION': 3, TENTATIVE: 4 };
const nameOf = (map: Record<string, number>, value: number | null) => Object.keys(map).find((key) => map[key] === value);

/** Android keeps all-day dates at midnight UTC. */
const millis = (t: Time) => (t.isDate ? Date.UTC(t.year, t.month - 1, t.day) : instant(t));
const compact = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
const inputOf = (ms: number, allDay: boolean) => new Date(ms).toISOString().slice(0, allDay ? 10 : undefined);

function knownZone(id: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: id });
    return true;
  } catch {
    return false;
  }
}

function zoneOf(t: Time, deviceZone: string): string {
  if (t.isDate || t.zone === ICAL.Timezone.utcTimezone) return 'UTC';
  if (t.zone === ICAL.Timezone.localTimezone) return deviceZone;
  const id = t.zone.tzid;
  // Some programs prefix the usual name, as in "/example.org/20260101/Europe/Zurich".
  for (const candidate of [id, id.split('/').slice(-2).join('/')]) {
    if (/^[A-Za-z]+\/[A-Za-z_+\-0-9/]+$/.test(candidate) && knownZone(candidate)) return candidate;
  }
  // Unknown names such as "W. Europe Standard Time": use the phone's zone if both agree in winter and summer.
  const agrees = [0, 180].every((days) => {
    const wall = t.clone();
    wall.adjust(days, 0, 0, 0);
    const local = wall.clone();
    local.zone = intlZone(deviceZone);
    return instant(wall) === instant(local);
  });
  return agrees ? deviceZone : 'UTC';
}

export function durationSeconds(value: string): number {
  // Android's own calendar writes "P3600S", without the T.
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!match) throw new Error('Invalid duration.');
  const [w, d, h, m, s] = match.slice(2).map((part) => Number(part ?? 0));
  return (((w * 7 + d) * 24 + h) * 60 + m) * 60 + s;
}

const endOf = (columns: PhoneEventColumns) => columns.dtend ?? columns.dtstart + durationSeconds(columns.duration ?? 'P0D') * 1000;

function ruleOf(component: Component, allDay: boolean): string | null {
  const rules = component.getAllProperties('rrule').map((p) => String(p.getFirstValue()));
  // Android wants UNTIL to have the same type as the start.
  const until = (rule: string) =>
    rule.replace(/UNTIL=(\d{8})(T\d{6}Z?)?/, (all, date: string, time?: string) => (allDay ? `UNTIL=${date}` : time ? all : `UNTIL=${date}T235959Z`));
  return rules.length ? rules.map(until).join('\n') : null;
}

function datesOf(component: Component, name: 'rdate' | 'exdate', start: Time): string | null {
  const times = component.getAllProperties(name).flatMap((p) => p.getValues() as unknown[]);
  const stamps = times.flatMap((value) => {
    const time = value instanceof ICAL.Period ? value.start : value;
    return time instanceof ICAL.Time ? [compact(millis(time))] : [];
  });
  if (!stamps.length) return null;
  // Android ignores the start of an event that repeats only on listed dates.
  if (name === 'rdate' && !component.hasProperty('rrule')) stamps.unshift(compact(millis(start)));
  return [...new Set(stamps)].join(',');
}

/** VALARMs that Android can show: a pop-up some minutes before the start. */
function reminderAlarms(component: Component): Map<Component, number> {
  const result = new Map<Component, number>();
  for (const alarm of component.getAllSubcomponents('valarm')) {
    const trigger = alarm.getFirstProperty('trigger');
    const value = trigger?.getFirstValue();
    if (!['DISPLAY', 'AUDIO'].includes(prop(alarm, 'action').toUpperCase()) || !(value instanceof ICAL.Duration)) continue;
    if (String(trigger!.getParameter('related') ?? 'START').toUpperCase() === 'END') continue;
    const minutes = Math.round(-value.toSeconds() / 60);
    if (minutes >= 0) result.set(alarm, minutes);
  }
  return result;
}

const sorted = (minutes: Iterable<number>) => [...new Set(minutes)].sort((a, b) => a - b);

function describe(event: Event, email: string, deviceZone: string, series?: Event): PhoneEvent {
  const { component, startDate, endDate } = event;
  const allDay = startDate.isDate;
  const dtstart = millis(startDate);
  const end = Math.max(millis(endDate), dtstart + (allDay ? DAY : 0));
  const rrule = series ? null : ruleOf(component, allDay);
  const rdate = series ? null : datesOf(component, 'rdate', startDate);
  const recurring = !!(rrule || rdate);
  const organizer = emailOf(event.organizer || series?.organizer) || null;
  const own = scopedAttendee(component, email);
  const partstat = (value: unknown) => PARTSTAT[String(value ?? 'NEEDS-ACTION').toUpperCase()] ?? 0;
  return {
    columns: {
      title: event.summary || '',
      description: event.description || '',
      eventLocation: event.location || '',
      dtstart,
      dtend: recurring ? null : end,
      duration: recurring ? (allDay ? `P${Math.round((end - dtstart) / DAY)}D` : `PT${Math.round((end - dtstart) / 1000)}S`) : null,
      eventTimezone: zoneOf(startDate, deviceZone),
      eventEndTimezone: recurring ? null : zoneOf(endDate, deviceZone),
      allDay: allDay ? 1 : 0,
      rrule,
      rdate,
      exdate: series ? null : datesOf(component, 'exdate', startDate),
      eventStatus: EVENT_STATUS[prop(component, 'status').toUpperCase()] ?? null,
      availability: prop(component, 'transp').toUpperCase() === 'TRANSPARENT' ? 1 : 0,
      accessLevel: ACCESS[prop(component, 'class').toUpperCase()] ?? 0,
      organizer,
      selfAttendeeStatus: own ? partstat(own.getParameter('partstat')) : 0,
    },
    reminders: sorted(reminderAlarms(component).values()),
    attendees: component.getAllProperties('attendee').flatMap((attendee) => {
      const address = emailOf(attendee.getFirstValue());
      if (!address) return [];
      return [
        {
          attendeeName: String(attendee.getParameter('cn') ?? ''),
          attendeeEmail: address,
          attendeeRelationship: address === organizer ? 2 : 1,
          attendeeType: String(attendee.getParameter('role') ?? '').toUpperCase() === 'OPT-PARTICIPANT' ? 2 : 1,
          attendeeStatus: partstat(attendee.getParameter('partstat')),
        },
      ];
    }),
  };
}

function mainOf(root: Component) {
  const components = root.getAllSubcomponents('vevent');
  const main = components.find((c) => !detached(c)) ?? components[0];
  if (!main) throw new Error('The calendar resource has no event.');
  const uid = prop(main, 'uid');
  const exceptions = detached(main) ? [] : components.filter((c) => detached(c) && prop(c, 'uid') === uid).map((c) => new ICAL.Event(c));
  return { uid, main: new ICAL.Event(main), exceptions };
}

/** `email` is the mailbox, whose answer to invitations is shown as the user's own. */
export function toPhoneEvent(data: string, email: string, deviceZone: string): PhoneEventSet {
  const root = parseCalendar(data);
  const { main, exceptions } = mainOf(root);
  const result: PhoneEventSet = {
    ...describe(main, email, deviceZone, detached(main.component) ? main : undefined),
    exceptions: exceptions.map((event) => ({ ...describe(event, email, deviceZone, main), originalInstanceTime: millis(event.recurrenceId) })),
  };
  if (prop(root, 'method').toUpperCase() === 'CANCEL') result.columns.eventStatus = CANCELED;
  return result;
}

/** Apply what differs between `before` (the server's version) and `after` (the phone's). */
function applyChanges(event: Event, before: PhoneEvent, after: PhoneEvent, email: string, isException: boolean): boolean {
  const { component } = event;
  const [b, a] = [before.columns, after.columns];
  let changed = false;
  const change = (differs: boolean, apply: () => void) => {
    if (!differs) return;
    apply();
    changed = true;
  };
  const text = (name: string, from: string, to: string | null) =>
    change(from !== (to ?? ''), () => (to ? component.updatePropertyWithValue(name, to) : void component.removeAllProperties(name)));

  const answer = nameOf(PARTSTAT, a.selfAttendeeStatus);
  const own = scopedAttendee(component, email);
  change(!!own && !!answer && answer !== 'NEEDS-ACTION' && a.selfAttendeeStatus !== b.selfAttendeeStatus, () => {
    own!.setParameter('partstat', answer!);
    own!.removeParameter('rsvp');
  });

  const reminders = sorted(after.reminders.filter((minutes) => minutes >= 0));
  change(reminders.join() !== before.reminders.join(), () => {
    const existing = reminderAlarms(component);
    for (const [alarm, minutes] of existing) if (!reminders.includes(minutes)) component.removeSubcomponent(alarm);
    for (const minutes of reminders) {
      if (before.reminders.includes(minutes)) continue;
      const alarm = new ICAL.Component('valarm');
      alarm.addPropertyWithValue('action', 'DISPLAY');
      alarm.addPropertyWithValue('description', a.title || 'Reminder');
      alarm.addPropertyWithValue('trigger', ICAL.Duration.fromSeconds(-minutes * 60));
      component.addSubcomponent(alarm);
    }
  });

  // Only the organizer may change an invitation; the server's version comes back to the phone.
  if (b.organizer && b.organizer !== email.toLowerCase()) return changed;

  text('summary', b.title, a.title);
  text('description', b.description, a.description);
  text('location', b.eventLocation, a.eventLocation);

  const allDay = !!a.allDay;
  const zoneChanged = !allDay && (a.eventTimezone !== b.eventTimezone || !!b.allDay);
  change(a.dtstart !== b.dtstart || endOf(a) !== endOf(b) || allDay !== !!b.allDay || zoneChanged, () => {
    const zone: Zone = !zoneChanged ? event.startDate.zone : a.eventTimezone === 'UTC' ? ICAL.Timezone.utcTimezone : intlZone(a.eventTimezone);
    event.startDate = timeFromInput(inputOf(a.dtstart, allDay), allDay, zone);
    event.endDate = timeFromInput(inputOf(Math.max(endOf(a), a.dtstart + (allDay ? DAY : 0)), allDay), allDay, zone);
  });

  if (!isException) {
    change((a.rrule || null) !== b.rrule, () => {
      component.removeAllProperties('rrule');
      for (const rule of (a.rrule ?? '').split('\n').filter(Boolean)) {
        const value = allDay ? rule.replace(/(UNTIL=\d{8})T\d{6}Z?/, '$1') : rule;
        component.addPropertyWithValue('rrule', ICAL.Recur.fromString(value.replace(/^RRULE:/i, '')));
      }
    });
    change((a.exdate || null) !== b.exdate, () => {
      component.removeAllProperties('exdate');
      for (const ms of parseDates(a.exdate ?? '')) {
        const time = timeFromInput(inputOf(ms, allDay), allDay, event.startDate.zone);
        const property = new ICAL.Property('exdate');
        if (allDay) property.resetType('date');
        else if (![ICAL.Timezone.utcTimezone, ICAL.Timezone.localTimezone].includes(time.zone)) property.setParameter('tzid', time.zone.tzid);
        property.setValue(time);
        component.addProperty(property);
      }
    });
  }
  change(a.eventStatus !== null && a.eventStatus !== (b.eventStatus ?? EVENT_STATUS.CONFIRMED), () =>
    component.updatePropertyWithValue('status', nameOf(EVENT_STATUS, a.eventStatus) ?? 'CONFIRMED'),
  );
  change((a.availability === 1) !== (b.availability === 1), () => component.updatePropertyWithValue('transp', a.availability === 1 ? 'TRANSPARENT' : 'OPAQUE'));
  change((a.accessLevel ?? 0) !== b.accessLevel, () => component.updatePropertyWithValue('class', nameOf(ACCESS, a.accessLevel) ?? 'PUBLIC'));
  return changed;
}

/** "[zone;]20260105T080000Z,…"; dates without Z are wall-clock times of the zone. */
function parseDates(value: string): number[] {
  return value.split('\n').flatMap((line) => {
    const [zoneId, list] = line.includes(';') ? line.split(';') : ['UTC', line];
    return list.split(',').filter(Boolean).map((stamp) => {
      const parts = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/.exec(stamp.trim());
      if (!parts) throw new Error('Invalid excluded date.');
      const [year, month, day, hour, minute, second] = parts.slice(1, 7).map((part) => Number(part ?? 0));
      if (!parts[4] || parts[7] || zoneId === 'UTC') return Date.UTC(year, month - 1, day, hour, minute, second);
      return instant(new ICAL.Time({ year, month, day, hour, minute, second, isDate: false }, intlZone(zoneId)));
    });
  });
}

/** The server's copy with the phone's changes; the same string when there are none. */
export function mergePhoneEvent(data: string, email: string, phone: PhoneEventSet, deviceZone: string): string {
  const root = parseCalendar(data);
  const { uid, main } = mainOf(root);
  const standalone = detached(main.component);
  let changed = applyChanges(main, describe(main, email, deviceZone, standalone ? main : undefined), phone, email, standalone);
  if (changed) stamp(main.component);
  const recurring = main.component.hasProperty('rrule') || main.component.hasProperty('rdate');
  if (!standalone && !recurring) {
    // No longer a series: its single changes have nothing to refer to.
    for (const component of root.getAllSubcomponents('vevent').filter((c) => detached(c) && prop(c, 'uid') === uid)) {
      root.removeSubcomponent(component);
      changed = true;
    }
  } else if (!standalone) {
    for (const exception of phone.exceptions) {
      const count = root.getAllSubcomponents('vevent').length;
      const allDay = main.startDate.isDate;
      const key = recurrenceKey(timeFromInput(inputOf(exception.originalInstanceTime, allDay), allDay, main.startDate.zone));
      const event = eventForEdit(root, uid, key);
      if (applyChanges(event, describe(event, email, deviceZone, main), exception, email, true)) {
        stamp(event.component);
        changed = true;
      } else if (root.getAllSubcomponents('vevent').length > count) {
        root.removeSubcomponent(event.component);
      }
    }
  }
  return changed ? root.toString() : data;
}

/** An event created on the phone. */
export function newPhoneEvent(phone: PhoneEventSet, uid: string, email: string, deviceZone: string): string {
  const { columns } = phone;
  const allDay = !!columns.allDay;
  const base = createEventData(
    {
      title: columns.title || '-',
      start: inputOf(columns.dtstart, allDay),
      end: inputOf(Math.max(endOf(columns), columns.dtstart + (allDay ? DAY : 0)), allDay),
      allDay,
      zone: columns.eventTimezone && columns.eventTimezone !== 'UTC' ? columns.eventTimezone : undefined,
    },
    uid,
  );
  return mergePhoneEvent(base, email, phone, deviceZone);
}
