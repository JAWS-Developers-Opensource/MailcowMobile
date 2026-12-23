/**
 * Two-way sync between the server and the phone's own calendars and contacts (Android).
 *
 * Android marks what other apps change as dirty or deleted. Those changes are sent first, each
 * based on the version last seen; when the server has a newer one, the server wins. Then every
 * object whose version differs is copied to the phone. All state is kept in Android's sync
 * columns, so there is no second database that could disagree.
 */

import * as Crypto from 'expo-crypto';
import type { Operation, PhoneStore, Row } from '../modules/phone-sync';
import type { DavCollection, DavResource, MailcowAccount } from '../types';
import { mergePhoneContact, newPhoneContact, toPhoneContact, CONTACT_KINDS, PHOTO, type ContactRow } from '../utils/phoneContacts';
import { mergePhoneEvent, newPhoneEvent, toPhoneEvent, type PhoneEvent, type PhoneEventColumns, type PhoneEventSet } from '../utils/phoneEvents';
import { DEFAULT_CALENDAR_COLOR } from './caldav';
import { DavClient, DavError } from './dav';

const HISTORY = 365 * 86_400_000;
const BATCH = 50;
/** Version of an object that was given a URL but may not have reached the server yet. */
const NEW = 'new';

interface LocalItem {
  id: number;
  url: string | null;
  /** Version last copied to the phone; empty after sending a change. */
  etag: string;
  dirty: boolean;
  deleted: boolean;
}

/** One calendar or address book on the phone. */
interface LocalCollection {
  list(): Promise<LocalItem[]>;
  read(id: number): Promise<unknown>;
  /** The object to send, based on the server's copy unless it is new. */
  encode(content: unknown, original?: string): string;
  /** Remember the URL and version of a changed item, which stays marked as changed. */
  assign(id: number, url: string, etag: string): Promise<void>;
  /** The change was sent or given up. */
  clean(id: number): Promise<void>;
  write(resource: DavResource, id?: number): Promise<void>;
  remove(id: number): Promise<void>;
}

export interface SyncResult {
  /** Changes made on the phone that the server refused; they are tried again next time. */
  failed: number;
  /** Objects on the server that could not be read. */
  skipped: number;
}

/** Errors that concern one object only; anything else stops the sync. */
const isRefusal = (error: unknown) => !(error instanceof TypeError) && !(error instanceof DavError && (error.status === 401 || error.status >= 500));
const isConflict = (error: unknown) => error instanceof DavError && [404, 409, 410, 412].includes(error.status);

export async function syncCollection(dav: DavClient, collection: DavCollection, local: LocalCollection, filter = ''): Promise<SyncResult> {
  const result: SyncResult = { failed: 0, skipped: 0 };

  const send = async (item: LocalItem) => {
    if (item.deleted) {
      if (item.url && item.etag !== NEW && collection.canDelete) {
        const [current] = await dav.fetch(collection, [item.url]);
        // Changed elsewhere in the meantime: it comes back below.
        if (current && (!item.etag || current.etag === item.etag)) {
          await dav.remove(item.url, current.etag).catch((error) => {
            if (!isConflict(error)) throw error;
          });
        }
      }
      return local.remove(item.id);
    }
    const isNew = !item.url || item.etag === NEW;
    if (isNew && !collection.canCreate) return void result.failed++;
    const content = await local.read(item.id);
    const url = item.url ?? dav.newUrl(collection);
    // Recorded before sending: if the app stops half-way, the next run finds the object instead of adding it twice.
    if (!item.url) await local.assign(item.id, url, NEW);
    const [current] = item.url ? await dav.fetch(collection, [url]) : [];
    try {
      if (!current) {
        if (isNew) await dav.put(url, local.encode(content));
      } else if (collection.canEdit && (isNew || !item.etag || current.etag === item.etag)) {
        const data = local.encode(content, current.data);
        if (data !== current.data) await dav.put(url, data, current.etag);
      }
    } catch (error) {
      if (!isConflict(error)) throw error;
    }
    // An empty version makes the server's copy replace the phone's below.
    await local.assign(item.id, url, '');
    // Edited again while sending: leave it marked, so that the next run sends the rest.
    if (JSON.stringify(await local.read(item.id)) === JSON.stringify(content)) await local.clean(item.id);
  };

  for (const item of await local.list()) {
    if (!item.dirty && !item.deleted) continue;
    try {
      await send(item);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      result.failed++;
    }
  }

  const versions = await dav.versions(collection, filter);
  for (const item of await local.list()) {
    if (item.url && !item.dirty && !item.deleted && !versions.has(item.url)) await local.remove(item.id);
  }
  const known = new Map((await local.list()).map((item) => [item.url, item]));
  const wanted = [...versions].filter(([url, etag]) => known.get(url)?.etag !== etag).map(([url]) => url);
  for (let start = 0; start < wanted.length; start += BATCH) {
    const resources = await dav.fetch(collection, wanted.slice(start, start + BATCH));
    // Read again: the user may have changed something since.
    const items = new Map((await local.list()).map((item) => [item.url, item]));
    for (const resource of resources) {
      const item = items.get(resource.url);
      if (item?.dirty || item?.deleted) continue;
      try {
        await local.write(resource, item?.id);
      } catch {
        result.skipped++;
      }
    }
  }
  return result;
}

// ─── Calendars ───────────────────────────────────────────────────────────────

const EVENT_COLUMNS: (keyof PhoneEventColumns)[] = [
  'title', 'description', 'eventLocation', 'dtstart', 'dtend', 'duration', 'eventTimezone', 'eventEndTimezone', 'allDay',
  'rrule', 'rdate', 'exdate', 'eventStatus', 'availability', 'accessLevel', 'organizer', 'selfAttendeeStatus',
];

export function calendarOnPhone(store: PhoneStore, name: string, calendarId: number, email: string, deviceZone: string): LocalCollection {
  const reminders = async (id: number) =>
    (await store.query(name, 'reminders', ['minutes'], { event_id: id })).map((row) => Number(row.minutes)).sort((a, b) => a - b);
  const columnsOf = (row: Row) => Object.fromEntries(EVENT_COLUMNS.map((column) => [column, row[column]])) as unknown as PhoneEventColumns;

  const insertChildren = (event: PhoneEvent, target: { event: number } | { index: number }): Operation[] => {
    const link = (values: Row): Pick<Operation, 'values' | 'refs'> =>
      'event' in target ? { values: { ...values, event_id: target.event } } : { values, refs: { event_id: target.index } };
    return [
      ...event.reminders.map((minutes): Operation => ({ type: 'insert', table: 'reminders', ...link({ minutes, method: 1 }) })),
      ...event.attendees.map((attendee): Operation => ({ type: 'insert', table: 'attendees', ...link({ ...attendee }) })),
    ];
  };
  const valuesOf = (event: PhoneEvent): Row => ({
    ...event.columns,
    calendar_id: calendarId,
    hasAlarm: event.reminders.length ? 1 : 0,
    hasAttendeeData: 1,
    dirty: 0,
  });

  return {
    list: async () => {
      const rows = await store.query(name, 'events', ['_id', '_sync_id', 'sync_data1', 'dirty', 'deleted', 'original_id'], { calendar_id: calendarId });
      const changed = new Set(rows.filter((row) => row.original_id !== null && (row.dirty || row.deleted)).map((row) => row.original_id));
      return rows
        .filter((row) => row.original_id === null)
        .map((row) => ({
          id: Number(row._id),
          url: (row._sync_id as string | null) || null,
          etag: String(row.sync_data1 ?? ''),
          dirty: !!row.dirty || changed.has(row._id),
          deleted: !!row.deleted,
        }));
    },
    read: async (id): Promise<PhoneEventSet> => {
      const [main] = await store.query(name, 'events', EVENT_COLUMNS, { _id: id });
      if (!main) throw new Error('The event is no longer on the phone.');
      const rows = await store.query(name, 'events', ['_id', 'originalInstanceTime', 'deleted', ...EVENT_COLUMNS], { original_id: id });
      const exceptions = [];
      for (const row of rows) {
        const columns = columnsOf(row);
        if (row.deleted) columns.eventStatus = 2;
        exceptions.push({ columns, reminders: await reminders(Number(row._id)), attendees: [], originalInstanceTime: Number(row.originalInstanceTime) });
      }
      return { columns: columnsOf(main), reminders: await reminders(id), attendees: [], exceptions };
    },
    encode: (content, original) =>
      original
        ? mergePhoneEvent(original, email, content as PhoneEventSet, deviceZone)
        : newPhoneEvent(content as PhoneEventSet, Crypto.randomUUID(), email, deviceZone),
    assign: async (id, url, etag) => {
      await store.apply(name, [{ type: 'update', table: 'events', values: { _sync_id: url, sync_data1: etag }, where: { _id: id } }]);
    },
    clean: async (id) => {
      await store.apply(name, [
        { type: 'delete', table: 'events', where: { original_id: id, deleted: 1 } },
        { type: 'update', table: 'events', values: { dirty: 0 }, where: { original_id: id } },
        { type: 'update', table: 'events', values: { dirty: 0 }, where: { _id: id } },
      ]);
    },
    remove: async (id) => {
      await store.apply(name, [
        { type: 'delete', table: 'events', where: { original_id: id } },
        { type: 'delete', table: 'events', where: { _id: id } },
      ]);
    },
    write: async (resource, id) => {
      const event = toPhoneEvent(resource.data, email, deviceZone);
      const values: Row = { ...valuesOf(event), _sync_id: resource.url, sync_data1: resource.etag };
      const operations: Operation[] = [];
      if (id === undefined) {
        operations.push({ type: 'insert', table: 'events', values }, ...insertChildren(event, { index: 0 }));
      } else {
        operations.push(
          { type: 'delete', table: 'events', where: { original_id: id } },
          { type: 'delete', table: 'reminders', where: { event_id: id } },
          { type: 'delete', table: 'attendees', where: { event_id: id } },
          { type: 'update', table: 'events', values, where: { _id: id } },
          ...insertChildren(event, { event: id }),
        );
      }
      for (const exception of event.exceptions) {
        const index = operations.length;
        operations.push(
          {
            type: 'insert',
            table: 'events',
            values: {
              ...valuesOf(exception),
              // An ID of its own makes Android report its deletion instead of forgetting it.
              _sync_id: `${resource.url}#${exception.originalInstanceTime}`,
              original_sync_id: resource.url,
              originalInstanceTime: exception.originalInstanceTime,
              originalAllDay: event.columns.allDay,
              ...(id === undefined ? {} : { original_id: id }),
            },
            ...(id === undefined ? { refs: { original_id: 0 } } : {}),
          },
          ...insertChildren(exception, { index }),
        );
      }
      await store.apply(name, operations);
    },
  };
}

const addResults = (a: SyncResult, b: SyncResult): SyncResult => ({ failed: a.failed + b.failed, skipped: a.skipped + b.skipped });
const argb = (color: string) => (0xff000000 | parseInt(color.slice(1), 16)) | 0;

async function syncCalendars(store: PhoneStore, name: string, account: MailcowAccount, dav: DavClient): Promise<SyncResult> {
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const remote = await dav.collections();
  if (!remote.length) throw new Error('The server returned no calendars.');
  const calendars = remote.filter((c) => !c.components.length || c.components.includes('VEVENT'));
  const existing = await store.query(name, 'calendars', ['_id', '_sync_id', 'sync_events']);
  for (const row of existing) {
    if (!calendars.some((c) => c.url === row._sync_id)) await store.apply(name, [{ type: 'delete', table: 'calendars', where: { _id: row._id } }]);
  }
  const since = new Date(Date.now() - HISTORY).toISOString().replace(/[-:]|\.\d+/g, '');
  const filter = `<c:comp-filter name="VEVENT"><c:time-range start="${since}"/></c:comp-filter>`;
  let result: SyncResult = { failed: 0, skipped: 0 };
  for (const calendar of calendars) {
    const row = existing.find((r) => r._sync_id === calendar.url);
    const values: Row = {
      calendar_displayName: calendar.name,
      calendar_color: argb(calendar.color ?? DEFAULT_CALENDAR_COLOR),
      calendar_access_level: calendar.canEdit ? 700 : 200,
    };
    let id = Number(row?._id);
    if (row) {
      await store.apply(name, [{ type: 'update', table: 'calendars', values, where: { _id: id } }]);
      // Switched off by the user in the calendar app.
      if (row.sync_events === 0) continue;
    } else {
      const [inserted] = await store.apply(name, [
        {
          type: 'insert',
          table: 'calendars',
          values: { ...values, _sync_id: calendar.url, name: calendar.name, ownerAccount: account.emailAddress, visible: 1, sync_events: 1, allowedReminders: '1' },
        },
      ]);
      if (!inserted) throw new Error('The phone did not create the calendar.');
      id = inserted;
    }
    result = addResults(result, await syncCollection(dav, calendar, calendarOnPhone(store, name, id, account.emailAddress, deviceZone), filter));
  }
  return result;
}

// ─── Contacts ────────────────────────────────────────────────────────────────

const DATA_COLUMNS = ['mimetype', ...Array.from({ length: 10 }, (_, i) => `data${i + 1}`)];

/** `adopt`: this address book also receives the contacts created on the phone. */
export function addressBookOnPhone(store: PhoneStore, name: string, book: DavCollection, groupId: number, adopt: boolean): LocalCollection {
  return {
    list: async () => {
      const rows = await store.query(name, 'rawContacts', ['_id', 'sourceid', 'sync1', 'sync2', 'dirty', 'deleted']);
      return rows
        .filter((row) => row.sync2 === book.url || (adopt && !row.sync2))
        .map((row) => ({
          id: Number(row._id),
          url: (row.sourceid as string | null) || null,
          etag: String(row.sync1 ?? ''),
          dirty: !!row.dirty || !row.sourceid,
          deleted: !!row.deleted,
        }));
    },
    read: async (id) =>
      ((await store.query(name, 'data', DATA_COLUMNS, { raw_contact_id: id })) as ContactRow[]).filter((row) => CONTACT_KINDS.includes(row.mimetype)),
    encode: (content, original) =>
      original ? mergePhoneContact(original, content as ContactRow[]) : newPhoneContact(content as ContactRow[], Crypto.randomUUID()),
    assign: async (id, url, etag) => {
      await store.apply(name, [{ type: 'update', table: 'rawContacts', values: { sourceid: url, sync1: etag, sync2: book.url }, where: { _id: id } }]);
    },
    clean: async (id) => {
      await store.apply(name, [{ type: 'update', table: 'rawContacts', values: { dirty: 0 }, where: { _id: id } }]);
    },
    remove: async (id) => {
      await store.apply(name, [{ type: 'delete', table: 'rawContacts', where: { _id: id } }]);
    },
    write: async (resource, id) => {
      const rows = toPhoneContact(resource.data);
      const values: Row = { sourceid: resource.url, sync1: resource.etag, sync2: book.url, dirty: 0 };
      const membership: Row = { mimetype: 'vnd.android.cursor.item/group_membership', data1: groupId };
      const operations: Operation[] = [];
      if (id === undefined) {
        operations.push({ type: 'insert', table: 'rawContacts', values });
        for (const row of [...rows, membership]) operations.push({ type: 'insert', table: 'data', values: row, refs: { raw_contact_id: 0 } });
      } else {
        // The contact itself stays, and with it favourites and links to other accounts.
        const kinds = [...CONTACT_KINDS, String(membership.mimetype), ...(rows.some((row) => row.mimetype === PHOTO) ? [PHOTO] : [])];
        for (const mimetype of kinds) operations.push({ type: 'delete', table: 'data', where: { raw_contact_id: id, mimetype } });
        for (const row of [...rows, membership]) operations.push({ type: 'insert', table: 'data', values: { ...row, raw_contact_id: id } });
        operations.push({ type: 'update', table: 'rawContacts', values, where: { _id: id } });
      }
      await store.apply(name, operations);
    },
  };
}

async function syncContacts(store: PhoneStore, name: string, dav: DavClient): Promise<SyncResult> {
  const books = await dav.collections();
  if (!books.length) throw new Error('The server returned no address books.');
  // Without this, contact apps hide new contacts until they belong to a group.
  await store.apply(name, [{ type: 'insert', table: 'settings', values: { ungrouped_visible: 1, should_sync: 1 } }]);
  const groups = await store.query(name, 'groups', ['_id', 'sourceid', 'title'], { deleted: 0 });
  for (const group of groups) {
    if (!group.sourceid || books.some((book) => book.url === group.sourceid)) continue;
    await store.apply(name, [
      { type: 'delete', table: 'rawContacts', where: { sync2: group.sourceid } },
      { type: 'delete', table: 'groups', where: { _id: group._id } },
    ]);
  }
  const target = books.find((book) => book.canCreate);
  let result: SyncResult = { failed: 0, skipped: 0 };
  for (const book of books) {
    const group = groups.find((g) => g.sourceid === book.url);
    let id = Number(group?._id);
    if (!group) {
      const [inserted] = await store.apply(name, [
        { type: 'insert', table: 'groups', values: { sourceid: book.url, title: book.name, group_visible: 1, group_is_read_only: 1 } },
      ]);
      if (!inserted) throw new Error('The phone did not create the contact list.');
      id = inserted;
    } else if (group.title !== book.name) {
      await store.apply(name, [{ type: 'update', table: 'groups', values: { title: book.name }, where: { _id: id } }]);
    }
    result = addResults(result, await syncCollection(dav, book, addressBookOnPhone(store, name, book, id, book === target)));
  }
  return result;
}

// ─── Accounts ────────────────────────────────────────────────────────────────

export interface PhoneSyncOptions {
  calendars: boolean;
  contacts: boolean;
}

/** The name shown in the phone's settings. */
export const phoneAccountName = (account: MailcowAccount) => `${account.emailAddress} (${new URL(account.davBaseUrl).host})`;

export async function syncAccountToPhone(
  store: PhoneStore,
  { account, password }: { account: MailcowAccount; password: string },
  options: PhoneSyncOptions,
): Promise<SyncResult> {
  const name = phoneAccountName(account);
  await store.addAccount(name);
  let result: SyncResult = { failed: 0, skipped: 0 };
  if (options.calendars) result = addResults(result, await syncCalendars(store, name, account, new DavClient(account, password, 'caldav')));
  if (options.contacts) result = addResults(result, await syncContacts(store, name, new DavClient(account, password, 'carddav')));
  return result;
}

/** Take calendars or contacts off the phone again. The server is not touched. */
export async function clearFromPhone(store: PhoneStore, account: MailcowAccount, what: keyof PhoneSyncOptions): Promise<void> {
  const name = phoneAccountName(account);
  if (!(await store.accounts()).includes(name)) return;
  for (const table of what === 'calendars' ? (['calendars'] as const) : (['rawContacts', 'groups'] as const)) {
    for (const row of await store.query(name, table, ['_id'])) await store.apply(name, [{ type: 'delete', table, where: { _id: row._id } }]);
  }
}
