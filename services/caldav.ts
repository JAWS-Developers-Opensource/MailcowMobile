import * as Crypto from 'expo-crypto';
import type { CalendarEvent, DavCollection, EventDraft, MailcowAccount, Participation, Task, TaskFields } from '../types';
import { changeEventData, createEventData, expandCalendar, parseTasks, saveTask } from '../utils/calendar';
import { DavClient } from './dav';

export const DEFAULT_CALENDAR_COLOR = '#375b87';

const supports = (collection: DavCollection, component: string) =>
  !collection.components.length || collection.components.includes(component);
const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');

export class CalDavService {
  private readonly dav: DavClient;

  constructor(
    private readonly account: MailcowAccount,
    password: string,
  ) {
    this.dav = new DavClient(account, password, 'caldav');
  }

  async getCalendars(): Promise<DavCollection[]> {
    return (await this.dav.collections()).filter((c) => supports(c, 'VEVENT'));
  }

  async getTaskLists(): Promise<DavCollection[]> {
    return (await this.dav.collections()).filter((c) => supports(c, 'VTODO'));
  }

  /** Recurring events are expanded; `skipped` counts resources that could not be read. */
  async getEvents(
    calendar: DavCollection,
    range: { startMs: number; endMs: number },
  ): Promise<{ events: CalendarEvent[]; skipped: number }> {
    const resources = await this.dav.objects(
      calendar,
      `<c:comp-filter name="VEVENT"><c:time-range start="${utc(range.startMs)}" end="${utc(range.endMs)}"/></c:comp-filter>`,
    );
    let skipped = 0;
    const events = resources.flatMap((resource) => {
      try {
        return expandCalendar(resource.data, this.account.emailAddress, range).map((occurrence) => ({
          ...occurrence,
          id: JSON.stringify([resource.url, occurrence.uid, occurrence.recurrenceId]),
          color: calendar.color ?? DEFAULT_CALENDAR_COLOR,
          resource,
        }));
      } catch {
        skipped++;
        return [];
      }
    });
    return { events, skipped };
  }

  createEvent(calendar: DavCollection, draft: EventDraft): Promise<void> {
    return this.dav.create(calendar, createEventData(draft, Crypto.randomUUID()));
  }

  /** `series` applies the change to every occurrence of a recurring event. */
  async updateEvent(event: CalendarEvent, draft: EventDraft, series: boolean): Promise<void> {
    const recurrenceId = series ? undefined : event.recurrenceId || undefined;
    await this.dav.update(
      event.resource,
      changeEventData(event.resource.data, event.uid, this.account.emailAddress, { kind: 'edit', draft, recurrenceId }),
    );
  }

  async deleteEvent(event: CalendarEvent, series: boolean): Promise<void> {
    const recurrenceId = series ? undefined : event.recurrenceId || undefined;
    await this.dav.update(
      event.resource,
      changeEventData(event.resource.data, event.uid, this.account.emailAddress, { kind: 'remove', recurrenceId }),
    );
  }

  async respond(event: CalendarEvent, participation: Participation, series: boolean): Promise<void> {
    const recurrenceId = series ? undefined : event.recurrenceId || undefined;
    await this.dav.update(
      event.resource,
      changeEventData(event.resource.data, event.uid, this.account.emailAddress, { kind: 'respond', participation, recurrenceId }),
    );
  }

  async getTasks(list: DavCollection): Promise<Task[]> {
    const resources = await this.dav.objects(list, '<c:comp-filter name="VTODO"/>');
    return resources.flatMap((resource) => {
      try {
        return parseTasks(resource.data).map(({ uid, ...fields }) => ({ ...fields, id: uid, resource }));
      } catch {
        return [];
      }
    });
  }

  createTask(list: DavCollection, fields: TaskFields): Promise<void> {
    return this.dav.create(list, saveTask(fields, Crypto.randomUUID()));
  }

  updateTask(task: Task, fields: TaskFields): Promise<void> {
    return this.dav.update(task.resource, saveTask(fields, task.id, task.resource.data));
  }

  deleteTask(task: Task): Promise<void> {
    return this.dav.update(task.resource, null);
  }
}
