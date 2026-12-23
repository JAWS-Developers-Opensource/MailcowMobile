/**
 * iCalendar handling, ported from MailcowClient (src/electron/core/calendar.ts).
 * Edits are applied to the original resource so unknown properties survive.
 */

import ICAL from 'ical.js';
import type { EventDraft, Occurrence, TaskFields, TaskPriority } from '../types';

export type Component = InstanceType<typeof ICAL.Component>;
export type Time = InstanceType<typeof ICAL.Time>;
export type Event = InstanceType<typeof ICAL.Event>;
export type Zone = InstanceType<typeof ICAL.Timezone>;
const DAY = 86_400_000;
const MAX_STEPS = 25_000;
export const emailOf = (value: unknown) => String(value ?? '').replace(/^mailto:/i, '').toLowerCase();
export const prop = (component: Component, name: string) => String(component.getFirstPropertyValue(name) ?? '');
export const detached = (component: Component) => component.hasProperty('recurrence-id');
const cancelled = (component: Component) => prop(component, 'status').toUpperCase() === 'CANCELLED';
const clone = (component: Component) => new ICAL.Component(JSON.parse(JSON.stringify(component.toJSON())));
export const instant = (t: Time) => t.toJSDate().getTime();
export const recurrenceKey = (t: Time) => t.isDate || t.zone === ICAL.Timezone.localTimezone ? t.toString() : new Date(instant(t)).toISOString();
export const scopedAttendee = (component: Component, email: string) => component.getAllProperties('attendee').find(p => emailOf(p.getFirstValue()) === email.toLowerCase());

interface TimeRange { startMs: number; endMs: number }

export function intlZone(tzid: string) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: tzid, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const offset = (ms: number) => {
    // Hermes on iOS lacks a reliable formatToParts; en-GB always yields dd/mm/yyyy, hh:mm:ss.
    const [day, month, year, hour, minute, second] = (format.format(ms).match(/\d+/g) ?? []).map(Number);
    return (Date.UTC(year, month - 1, day, hour, minute, second) - ms) / 1000;
  };
  const zone = ICAL.Timezone.fromData({ tzid });
  zone.utcOffset = (t: Time) => {
    const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
    const before = offset(wall - DAY), after = offset(wall + DAY);
    // RFC 5545: choose the first instance in a fold and the pre-gap offset in a gap.
    return before === after || offset(wall - before * 1000) === before ? before :
      offset(wall - after * 1000) === after ? after : before;
  };
  return zone;
}

export function parseCalendar(data: string): Component {
  if (typeof data !== 'string' || data.length > 2_000_000) throw new Error('Invalid or oversized calendar resource.');
  const root = new ICAL.Component(ICAL.parse(data));
  if (root.name !== 'vcalendar') throw new Error('Expected a VCALENDAR.');
  const embedded = root.getTimeZoneByID.bind(root);
  const zones = new Map<string, Zone>();
  root.getTimeZoneByID = id => {
    const defined = embedded(id);
    if (defined) return defined;
    if (!zones.has(id)) zones.set(id, intlZone(id));
    return zones.get(id)!;
  };
  return root;
}

function alarms(component: Component, startMs: number, endMs: number): Occurrence['alarms'] {
  const result: Occurrence['alarms'] = [];
  for (const alarm of component.getAllSubcomponents('valarm')) {
    const action = prop(alarm, 'action').toUpperCase();
    if (action !== 'DISPLAY' && action !== 'AUDIO') continue;
    const trigger = alarm.getFirstProperty('trigger'), value = trigger?.getFirstValue();
    if (!trigger || !(value instanceof ICAL.Time || value instanceof ICAL.Duration)) continue;
    const relative = value instanceof ICAL.Duration;
    const related = String(trigger.getParameter('related') ?? 'START').toUpperCase();
    const first = relative ? (related === 'END' ? endMs : startMs) + value.toSeconds() * 1000 : instant(value);
    const id = prop(alarm, 'uid') || prop(alarm, 'x-wr-alarmuid') || JSON.stringify([action, related, value.toString()]);
    const repeat = Number(prop(alarm, 'repeat')), step = alarm.getFirstPropertyValue('duration');
    const count = step instanceof ICAL.Duration && step.toSeconds() > 0 ? Math.min(Math.floor(repeat), 128) : 0;
    for (let i = 0; i <= count; i++) result.push({
      id: JSON.stringify([id, i]), triggerMs: first + i * (step instanceof ICAL.Duration ? step.toSeconds() * 1000 : 0),
    });
  }
  return result;
}

/** Expansion is resource-local: no process-global timezone registry or mutable alarm queue. */
export function expandCalendar(data: string, email: string, range: TimeRange): Occurrence[] {
  const root = parseCalendar(data), components = root.getAllSubcomponents('vevent');
  if (prop(root, 'method').toUpperCase() === 'CANCEL') return [];
  const result = new Map<string, Occurrence>();
  const groups = new Map<string, Component[]>();
  for (const component of components) {
    const uid = prop(component, 'uid');
    if (!uid) throw new Error('Calendar event has no UID.');
    if (!groups.has(uid)) groups.set(uid, []);
    groups.get(uid)!.push(component);
  }
  let steps = 0;
  for (const [uid, group] of groups) {
    const base = group.find(c => !detached(c));
    if (base && cancelled(base)) continue;
    const exceptions = group.filter(detached);
    const exceptionIds = new Set(exceptions.map(c => recurrenceKey(new ICAL.Event(c).recurrenceId)));
    const master = base ? new ICAL.Event(base, { exceptions, strictExceptions: true }) : undefined;
    const add = (event: Event, start: Time, end: Time, recurrenceId: string) => {
      if (cancelled(event.component)) return;
      const startMs = instant(start), endMs = instant(end);
      if (startMs >= range.endMs || Math.max(startMs + 1, endMs) <= range.startMs) return;
      const series = master ?? event;
      const attendee = scopedAttendee(event.component, email) ?? (base && scopedAttendee(base, email));
      result.set(JSON.stringify([uid, recurrenceId]), {
        uid, recurrenceId, startMs, endMs, allDay: start.isDate,
        title: event.summary || '', location: event.location || '', description: event.description || '',
        organizer: emailOf(event.organizer || series.organizer),
        participation: attendee ? String(attendee.getParameter('partstat') ?? 'NEEDS-ACTION').toUpperCase() : '',
        alarms: alarms(event.component, startMs, endMs),
      });
    };
    // A detached instance may move into the window even when its original start is outside it.
    for (const exception of exceptions) {
      if (cancelled(exception)) continue;
      const event = new ICAL.Event(exception);
      add(event, event.startDate, event.endDate, recurrenceKey(event.recurrenceId));
    }
    if (!master) continue;
    if (!master.isRecurring()) {
      add(master, master.startDate, master.endDate, '');
      continue;
    }
    const movedEarlier = Math.max(0, ...exceptions.filter(c => !cancelled(c)).map(c => {
      const event = new ICAL.Event(c);
      return event.modifiesFuture() ? instant(event.recurrenceId) - instant(event.startDate) : 0;
    }));
    const iterator = master.iterator();
    for (let t = iterator.next(); t; t = iterator.next()) {
      if (++steps > MAX_STEPS) throw new Error('Calendar recurrence exceeds the expansion limit.');
      if (instant(t) >= range.endMs + movedEarlier) break;
      if (exceptionIds.has(recurrenceKey(t))) continue;
      // ical.js returns the recurrence ID string, despite its Event|null declaration.
      const rangeId = String(master.findRangeException(t) ?? '');
      if (rangeId && exceptions.some(c => cancelled(c) && new ICAL.Event(c).recurrenceId.toString() === rangeId)) continue;
      const detail = master.getOccurrenceDetails(t);
      add(detail.item, detail.startDate, detail.endDate, recurrenceKey(t));
    }
  }
  return [...result.values()].sort((a, b) => a.startMs - b.startMs);
}

/** The first occurrence, which is what editing a whole series changes. */
export function seriesFields(data: string, uid: string) {
  const event = eventForEdit(parseCalendar(data), uid);
  return {
    title: event.summary || '', description: event.description || '', location: event.location || '',
    startMs: instant(event.startDate), endMs: instant(event.endDate), allDay: event.startDate.isDate,
  };
}

export function timeFromInput(input: string, allDay: boolean, zone: Zone): Time {
  if (allDay) {
    if (!/^\d{4}-\d\d-\d\d$/.test(input) || new Date(`${input}T00:00:00Z`).toISOString().slice(0, 10) !== input)
      throw new Error('Invalid all-day date.');
    return ICAL.Time.fromDateString(input);
  }
  const date = new Date(input);
  if (!Number.isFinite(+date)) throw new Error('Invalid event date.');
  if (zone === ICAL.Timezone.localTimezone) return ICAL.Time.fromJSDate(date, false);
  const utc = ICAL.Time.fromJSDate(date, true);
  if (zone === ICAL.Timezone.utcTimezone) return utc;
  // Find the local wall clock at this instant, preferring embedded VTIMEZONE over the OS registry.
  const guess = utc.convertToZone(zone);
  const delta = Math.round((+date - instant(guess)) / 1000);
  if (delta) guess.adjust(0, 0, 0, delta);
  return guess;
}

export function stamp(component: Component, increment = true) {
  component.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
  if (increment) component.updatePropertyWithValue('sequence', Number(prop(component, 'sequence')) + 1);
}

function applyDraft(event: Event, draft: EventDraft, zone: Zone) {
  if (typeof draft.title !== 'string' || !draft.title.trim() || draft.title.length > 4000) throw new Error('An event title is required.');
  const start = timeFromInput(draft.start, draft.allDay, zone);
  const end = timeFromInput(draft.end, draft.allDay, event.component.hasProperty('dtend') ? event.endDate.zone : zone);
  if (instant(end) < instant(start) || (start.isDate && instant(end) === instant(start))) throw new Error('The end must follow the start (all-day end dates are exclusive).');
  if (!event.component.hasProperty('dtstart') || event.startDate.isDate !== start.isDate || event.startDate.compare(start)) event.startDate = start;
  if (event.endDate.compare(end) || event.endDate.isDate !== end.isDate) event.endDate = end;
  event.summary = draft.title;
  if (draft.description !== undefined && (event.description || '') !== draft.description) event.description = draft.description;
  if (draft.location !== undefined && (event.location || '') !== draft.location) event.location = draft.location;
}

export function createEventData(draft: EventDraft, uid: string): string {
  const root = new ICAL.Component('vcalendar');
  root.addPropertyWithValue('prodid', '-//MailcowMobile//Calendar//EN');
  root.addPropertyWithValue('version', '2.0');
  const event = new ICAL.Event();
  root.addSubcomponent(event.component);
  event.uid = uid;
  const zone = draft.zone && !draft.allDay ? intlZone(draft.zone) : ICAL.Timezone.utcTimezone;
  applyDraft(event, draft, zone);
  if (draft.recurrence) {
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(draft.recurrence)) throw new Error('Invalid recurrence.');
    event.component.addPropertyWithValue('rrule', ICAL.Recur.fromString(`FREQ=${draft.recurrence}`));
  }
  if (draft.alarmMinutes !== undefined) {
    if (!Number.isInteger(draft.alarmMinutes) || draft.alarmMinutes < 0 || draft.alarmMinutes > 40_320) throw new Error('Invalid reminder.');
    const alarm = new ICAL.Component('valarm');
    alarm.addPropertyWithValue('action', 'DISPLAY');
    alarm.addPropertyWithValue('description', draft.title);
    alarm.addPropertyWithValue('trigger', ICAL.Duration.fromSeconds(-draft.alarmMinutes * 60));
    event.component.addSubcomponent(alarm);
  }
  stamp(event.component, false);
  return root.toString();
}

export function eventForEdit(root: Component, uid: string, recurrenceId?: string): Event {
  const events = root.getAllSubcomponents('vevent').filter(c => prop(c, 'uid') === uid);
  const masterComponent = events.find(c => !detached(c));
  if (!recurrenceId && masterComponent) return new ICAL.Event(masterComponent);
  const existing = events.filter(detached).map(c => new ICAL.Event(c)).find(e => recurrenceKey(e.recurrenceId) === recurrenceId);
  if (existing) return existing;
  if (!masterComponent || !recurrenceId) throw new Error('Event no longer exists.');
  const master = new ICAL.Event(masterComponent);
  const original = timeFromInput(recurrenceId, master.startDate.isDate, master.startDate.zone);
  const detail = master.getOccurrenceDetails(original);
  const copy = clone(detail.item.component);
  for (const name of ['rrule', 'rdate', 'exdate', 'exrule', 'recurrence-id']) copy.removeAllProperties(name);
  root.addSubcomponent(copy);
  const instance = new ICAL.Event(copy);
  instance.recurrenceId = original;
  instance.startDate = detail.startDate;
  instance.endDate = detail.endDate;
  return instance;
}

export function changeEventData(data: string, uid: string, accountEmail: string, change:
  | { kind: 'edit'; draft: EventDraft; recurrenceId?: string }
  | { kind: 'remove'; recurrenceId?: string }
  | { kind: 'respond'; participation: 'ACCEPTED' | 'TENTATIVE' | 'DECLINED'; recurrenceId?: string }
): string | null {
  const root = parseCalendar(data), event = eventForEdit(root, uid, change.recurrenceId);
  if (change.kind === 'respond') {
    const attendee = scopedAttendee(event.component, accountEmail);
    if (!event.organizer || !attendee || !['ACCEPTED', 'TENTATIVE', 'DECLINED'].includes(change.participation)) throw new Error('Not an invitation for this account.');
    if (attendee.getParameter('partstat') === change.participation) return data;
    attendee.setParameter('partstat', change.participation);
    attendee.removeParameter('rsvp');
    stamp(event.component, false);
  } else {
    if (event.organizer && emailOf(event.organizer) !== accountEmail.toLowerCase()) throw new Error('Only the organizer can change this event.');
    if (change.kind === 'remove') {
      if (!change.recurrenceId) {
        for (const c of root.getAllSubcomponents('vevent').filter(c => prop(c, 'uid') === uid)) root.removeSubcomponent(c);
        return root.getFirstSubcomponent('vevent') ? root.toString() : null;
      }
      event.component.updatePropertyWithValue('status', 'CANCELLED');
    } else {
      applyDraft(event, change.draft, event.startDate.zone);
    }
    stamp(event.component);
  }
  return root.toString();
}

// ─── Tasks (VTODO) ───────────────────────────────────────────────────────────

const PRIORITY: Record<TaskPriority, number> = { none: 0, low: 9, medium: 5, high: 1 };

export function parseTasks(data: string): (TaskFields & { uid: string })[] {
  return parseCalendar(data).getAllSubcomponents('vtodo').filter(c => !detached(c)).map(c => {
    const due = c.getFirstPropertyValue('due');
    const priority = Number(prop(c, 'priority'));
    const status = prop(c, 'status').toLowerCase();
    return {
      uid: prop(c, 'uid'),
      title: prop(c, 'summary'),
      description: prop(c, 'description') || undefined,
      dueDate: due instanceof ICAL.Time ? due.toString().slice(0, 10) : undefined,
      priority: !priority ? 'none' : priority < 5 ? 'high' : priority === 5 ? 'medium' : 'low',
      status: status === 'completed' || status === 'cancelled' || status === 'in-process' ? status : 'needs-action',
    };
  });
}

/** Create a task, or change only the edited fields of an existing one. */
export function saveTask(fields: TaskFields, uid: string, original?: string): string {
  if (!fields.title.trim()) throw new Error('A title is required.');
  let root: Component;
  let task: Component | undefined;
  if (original) {
    root = parseCalendar(original);
    task = root.getAllSubcomponents('vtodo').find(c => prop(c, 'uid') === uid && !detached(c));
    if (!task) throw new Error('Task no longer exists.');
  } else {
    root = new ICAL.Component('vcalendar');
    root.addPropertyWithValue('prodid', '-//MailcowMobile//Tasks//EN');
    root.addPropertyWithValue('version', '2.0');
    task = new ICAL.Component('vtodo');
    task.addPropertyWithValue('uid', uid);
    root.addSubcomponent(task);
  }
  const before = original ? parseTasks(original).find(t => t.uid === uid) : undefined;
  if (before?.title !== fields.title) task.updatePropertyWithValue('summary', fields.title);
  if ((before?.description ?? '') !== (fields.description ?? '')) {
    if (fields.description) task.updatePropertyWithValue('description', fields.description);
    else task.removeAllProperties('description');
  }
  if (before?.dueDate !== fields.dueDate) {
    task.removeAllProperties('due');
    if (fields.dueDate) {
      const due = timeFromInput(fields.dueDate, true, ICAL.Timezone.utcTimezone);
      // DUE may not precede DTSTART and must share its type.
      task.removeAllProperties('dtstart');
      task.addPropertyWithValue('due', due);
    }
  }
  if ((before?.priority ?? 'none') !== fields.priority) task.updatePropertyWithValue('priority', PRIORITY[fields.priority]);
  if (before?.status !== fields.status) {
    task.updatePropertyWithValue('status', fields.status.toUpperCase());
    task.removeAllProperties('completed');
    task.removeAllProperties('percent-complete');
    if (fields.status === 'completed') {
      task.addPropertyWithValue('completed', ICAL.Time.fromJSDate(new Date(), true));
      task.addPropertyWithValue('percent-complete', 100);
    }
  }
  stamp(task, !!original);
  return root.toString();
}
