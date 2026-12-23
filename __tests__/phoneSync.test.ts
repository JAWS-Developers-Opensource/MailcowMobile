import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

import type { DavCollection } from '../types';
import { DavError, type DavClient } from '../services/dav';
import { addressBookOnPhone, calendarOnPhone, syncCollection } from '../services/phoneSync';
import { FakePhone } from '../test-support/fakePhone';

let mockId = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${++mockId}` }));

const collection = (url: string, writable = true): DavCollection => ({ url, name: 'Personal', canCreate: writable, canEdit: writable, canDelete: writable, components: [] });
const CAL = collection('https://mail.example.test/cal/');
const BOOK = collection('https://mail.example.test/book/');

/** Versioned objects with conditional writes, like a DAV server. */
class FakeServer {
  objects = new Map<string, { data: string; etag: string }>();
  private version = 0;
  private counter = 0;
  puts = 0;
  /** Runs before each PUT, to act at the worst moment. */
  beforePut: () => void = () => undefined;
  set = (url: string, data: string) => void this.objects.set(url, { data, etag: `"${++this.version}"` });
  versions = async () => new Map([...this.objects].map(([url, { etag }]) => [url, etag]));
  fetch = async (c: DavCollection, urls: string[]) =>
    urls.flatMap((url) => (this.objects.has(url) ? [{ url, collectionUrl: c.url, ...this.objects.get(url)! }] : []));
  newUrl = (c: DavCollection) => `${c.url}new-${++this.counter}`;
  put = async (url: string, data: string, etag?: string) => {
    this.beforePut();
    this.puts++;
    if (this.objects.get(url)?.etag !== etag) throw new DavError('changed', 412);
    this.set(url, data);
  };
  remove = async (url: string, etag: string) => {
    if (this.objects.get(url)?.etag !== etag) throw new DavError('changed', 412);
    this.objects.delete(url);
  };
}

const event = (uid: string, title: string) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:t', 'BEGIN:VEVENT', `UID:${uid}`, 'DTSTART;TZID=Europe/Zurich:20260105T090000', 'DTEND;TZID=Europe/Zurich:20260105T100000',
    'RRULE:FREQ=WEEKLY;COUNT=4', 'EXDATE;TZID=Europe/Zurich:20260112T090000', `SUMMARY:${title}`, 'X-KEEP:yes', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:x', 'TRIGGER:-PT10M', 'END:VALARM', 'END:VEVENT',
    'BEGIN:VEVENT', `UID:${uid}`, 'RECURRENCE-ID;TZID=Europe/Zurich:20260119T090000', 'DTSTART;TZID=Europe/Zurich:20260119T140000', 'DTEND;TZID=Europe/Zurich:20260119T150000',
    'SUMMARY:Moved', 'ATTENDEE;CN=Bob:mailto:bob@example.test', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
const contact = (name: string) =>
  ['BEGIN:VCARD', 'VERSION:3.0', `UID:${name}`, `N:${name};Anna;;;`, `FN:Anna ${name}`, 'TEL;TYPE=CELL:+41790000001', 'BDAY:1990-02-03', 'ADR;TYPE=HOME:;;Main St 1;Zurich;;8000;Switzerland', 'X-KEEP:yes', 'END:VCARD'].join('\r\n');

function setup(writable = true) {
  const phone = new FakePhone();
  const server = new FakeServer();
  const local = calendarOnPhone(phone, 'me', 7, 'me@example.test', 'Europe/Zurich');
  const sync = () => syncCollection(server as unknown as DavClient, writable ? CAL : collection(CAL.url, false), local);
  const main = (title: string) => phone.tables.events.find((row) => row.title === title)!;
  return { phone, server, sync, main };
}
const A = `${CAL.url}a.ics`;

describe('phone sync', () => {
  it('copies, updates and removes what changed on the server, and is then quiet', async () => {
    const { phone, server, sync, main } = setup();
    server.set(A, event('a', 'One'));
    await sync();
    expect(phone.tables.events).toHaveLength(2);
    expect(phone.tables.events[1].original_id).toBe(phone.tables.events[0]._id);
    phone.log = [];
    await sync();
    expect(phone.log).toEqual([]);
    const id = main('One')._id;
    server.set(A, event('a', 'Two'));
    await sync();
    expect(main('Two')._id).toBe(id);
    expect(phone.tables.events).toHaveLength(2);
    expect(phone.tables.reminders).toHaveLength(1);
    server.objects.clear();
    await sync();
    expect(phone.tables.events).toEqual([]);
    expect(server.puts).toBe(0);
  });

  it('sends edits, new events and deletions made on the phone', async () => {
    const { phone, server, sync, main } = setup();
    server.set(A, event('a', 'One'));
    await sync();
    Object.assign(main('One'), { title: 'Edited', dirty: 1 });
    await phone.apply('me', [{ type: 'insert', table: 'events', values: { ...main('Moved'), calendar_id: 7, title: 'Created', _sync_id: null, original_id: null, original_sync_id: null, dirty: 1 } }]);
    expect(await sync()).toEqual({ failed: 0, skipped: 0 });
    expect(server.objects.get(A)!.data).toContain('SUMMARY:Edited');
    expect(server.objects.get(A)!.data).toContain('X-KEEP:yes');
    expect(server.objects.size).toBe(2);
    expect(phone.tables.events.filter((row) => row.dirty)).toEqual([]);
    main('Edited').deleted = 1;
    await sync();
    expect([...server.objects.keys()]).toEqual([`${CAL.url}new-1`]);
    expect(phone.tables.events.map((row) => row.title)).toEqual(['Created']);
  });

  it('sends an occurrence that was deleted on the phone', async () => {
    const { server, sync, main, phone } = setup();
    server.set(A, event('a', 'One'));
    await sync();
    main('Moved').deleted = 1;
    await sync();
    expect(server.objects.get(A)!.data).toContain('STATUS:CANCELLED');
    expect(phone.tables.events.every((row) => !row.deleted && !row.dirty)).toBe(true);
  });

  it('lets the server win when both sides changed', async () => {
    const { phone, server, sync, main } = setup();
    server.set(A, event('a', 'One'));
    await sync();
    Object.assign(main('One'), { title: 'Phone', dirty: 1 });
    server.set(A, event('a', 'Server'));
    await sync();
    expect(server.puts).toBe(0);
    expect(phone.tables.events[0]).toMatchObject({ title: 'Server', dirty: 0 });
    main('Server').deleted = 1;
    server.set(A, event('a', 'Newer'));
    await sync();
    expect(main('Newer')).toMatchObject({ deleted: 0 });
  });

  it('keeps an edit made while the previous one is being sent', async () => {
    const { server, sync, main } = setup();
    server.set(A, event('a', 'One'));
    await sync();
    const row = main('One');
    Object.assign(row, { title: 'First', dirty: 1 });
    server.beforePut = () => void (row.title = 'Second');
    await sync();
    expect(row).toMatchObject({ title: 'Second', dirty: 1 });
    await sync();
    expect(server.objects.get(A)!.data).toContain('SUMMARY:Second');
    expect(row.dirty).toBe(0);
  });

  it('does not create a new event twice when it is interrupted', async () => {
    for (const arrived of [true, false]) {
      const { phone, server, sync } = setup();
      await phone.apply('me', [{ type: 'insert', table: 'events', values: { calendar_id: 7, title: 'New', dtstart: Date.UTC(2026, 0, 5), dtend: Date.UTC(2026, 0, 6), eventTimezone: 'UTC', allDay: 1, dirty: 1 } }]);
      const put = server.put;
      server.put = async (...args) => {
        if (arrived) await put(...args);
        throw new TypeError('Network request failed');
      };
      await expect(sync()).rejects.toThrow('Network');
      expect(phone.tables.events[0].dirty).toBe(1);
      server.put = put;
      await sync();
      expect(server.objects.size).toBe(1);
      expect(phone.tables.events).toHaveLength(1);
      expect(phone.tables.events[0].dirty).toBe(0);
    }
  });

  it('keeps a refused change for later and does not send to a read-only calendar', async () => {
    const { phone, server, sync, main } = setup();
    server.set(A, event('a', 'One'));
    await sync();
    Object.assign(main('One'), { title: 'Refused', dirty: 1 });
    server.beforePut = () => {
      throw new DavError('bad', 400);
    };
    expect(await sync()).toMatchObject({ failed: 1 });
    expect(phone.tables.events[0]).toMatchObject({ title: 'Refused', dirty: 1 });

    const other = setup(false);
    other.server.set(A, event('a', 'One'));
    await other.sync();
    Object.assign(other.main('One'), { title: 'Local', dirty: 1 });
    await other.sync();
    expect(other.server.puts).toBe(0);
    expect(other.phone.tables.events[0].title).toBe('One');
  });

  it('syncs contacts both ways without replacing the contact on the phone', async () => {
    const phone = new FakePhone();
    const server = new FakeServer();
    const local = addressBookOnPhone(phone, 'me', BOOK, 5, true);
    const sync = () => syncCollection(server as unknown as DavClient, BOOK, local);
    const url = `${BOOK.url}a.vcf`;
    server.set(url, contact('Rossi'));
    await sync();
    const [raw] = phone.tables.rawContacts;
    server.set(url, contact('Bianchi'));
    await sync();
    expect(phone.tables.rawContacts).toEqual([expect.objectContaining({ _id: raw._id })]);
    const number = phone.tables.data.find((row) => row.data1 === '+41790000001')!;
    number.data1 = '+41790000009';
    phone.tables.rawContacts[0].dirty = 1;
    const [created] = await phone.apply('me', [{ type: 'insert', table: 'rawContacts', values: { dirty: 1 } }]);
    await phone.apply('me', [{ type: 'insert', table: 'data', values: { raw_contact_id: created, mimetype: 'vnd.android.cursor.item/name', data1: 'New Person' } }]);
    await sync();
    expect(server.objects.get(url)!.data).toContain('+41790000009');
    expect(server.objects.get(url)!.data).toContain('X-KEEP:yes');
    expect(server.objects.get(`${BOOK.url}new-1`)!.data).toContain('FN:New Person');
    phone.tables.rawContacts.find((row) => row._id === created)!.deleted = 1;
    await sync();
    expect(server.objects.size).toBe(1);
    server.puts = 0;
    await sync();
    expect(server.puts).toBe(0);
  });

  /** PhoneStoreTest.kt runs these same operations against Android's real storage. */
  it('matches the operations tested on Android', async () => {
    const phone = new FakePhone(900_001);
    const calendar = calendarOnPhone(phone, 'me', 900_000, 'me@example.test', 'Europe/Zurich');
    const book = addressBookOnPhone(phone, 'me', BOOK, 900_000, true);
    const fixture: Record<string, unknown> = {};
    const record = async (name: string, work: () => Promise<unknown>) => {
      phone.log = [];
      await work();
      fixture[name] = phone.log.flat();
    };
    const resource = (data: string) => ({ url: A, collectionUrl: CAL.url, etag: '"1"', data });
    await record('eventInsert', () => calendar.write(resource(event('a', 'One'))));
    const eventId = Number(phone.tables.events[0]._id);
    await record('eventUpdate', () => calendar.write(resource(event('a', 'Two')), eventId));
    await record('eventClean', () => calendar.clean(eventId));
    await record('eventRemove', () => calendar.remove(eventId));
    await record('contactInsert', () => book.write(resource(contact('Rossi'))));
    const contactId = Number(phone.tables.rawContacts[0]._id);
    await record('contactUpdate', () => book.write(resource(contact('Bianchi')), contactId));
    await record('contactClean', () => book.clean(contactId));
    await record('contactRemove', () => book.remove(contactId));
    Object.assign(fixture, { eventId, contactId, parentId: 900_000 });
    const path = join(__dirname, '../modules/phone-sync/android/src/androidTest/assets/operations.json');
    const json = `${JSON.stringify(fixture, null, 1)}\n`;
    if (process.env.UPDATE_FIXTURES) writeFileSync(path, json);
    expect(readFileSync(path, 'utf8')).toBe(json);
  });
});
