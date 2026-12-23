/**
 * Contacts as Android stores them (one row per name, number, address…), and back. As with events,
 * only what was changed on the phone is applied to the server's vCard.
 */

import ICAL from 'ical.js';
import { card, structured, val, type Card } from './vcard';

export type PhoneValue = string | number | null | { base64: string };
/** A row of ContactsContract.Data: `mimetype` and `data1` to `data15`. */
export type ContactRow = { mimetype: string } & Record<string, PhoneValue>;

const item = (name: string) => `vnd.android.cursor.item/${name}`;
export const PHOTO = item('photo');
const NAME = item('name');
const PHONE = item('phone_v2');
const EMAIL = item('email_v2');
const ORGANIZATION = item('organization');
const ADDRESS = item('postal-address_v2');
const WEBSITE = item('website');
const EVENT = item('contact_event');
const NOTE = item('note');
/** The rows this file reads and replaces. Any other kind stays as it is on the phone. */
export const CONTACT_KINDS = [NAME, PHONE, EMAIL, ORGANIZATION, ADDRESS, WEBSITE, EVENT, NOTE];
const BIRTHDAY = 3;
const MAX_PHOTO = 700_000;

interface Entry {
  value: string;
  kind: number;
}
interface Fields {
  /** Family, given, middle, prefix, suffix: the order of the vCard N property. */
  name: string[];
  displayName: string;
  company: string;
  title: string;
  phones: Entry[];
  emails: Entry[];
  /** `value` holds the seven parts of the vCard ADR property as JSON. */
  addresses: Entry[];
  websites: Entry[];
  birthday: string;
  note: string;
}

const types = (property: ReturnType<Card['getAllProperties']>[number]) =>
  [property.getParameter('type') ?? []].flat().flatMap((type) => String(type).toUpperCase().split(','));
const placeKind = (t: string[]) => (t.includes('HOME') ? 1 : t.includes('WORK') ? 2 : 3);
const PLACE: Record<number, string[]> = { 1: ['HOME'], 2: ['WORK'] };
const phoneKind = (t: string[]) =>
  t.includes('FAX') ? (t.includes('HOME') ? 5 : 4) : t.includes('PAGER') ? 6 : t.includes('CELL') ? 2 : t.includes('HOME') ? 1 : t.includes('WORK') ? 3 : 7;
const PHONE_TYPES: Record<number, string[]> = { 1: ['HOME'], 2: ['CELL'], 3: ['WORK'], 4: ['WORK', 'FAX'], 5: ['HOME', 'FAX'], 6: ['PAGER'], 17: ['WORK', 'CELL'] };

const pad = (parts: string[], length: number) => Array.from({ length }, (_, i) => [parts[i] ?? ''].flat().join(','));
const telephone = (value: unknown) => String(value ?? '').replace(/^tel:/i, '');

function addressParts(property: ReturnType<Card['getAllProperties']>[number]): string {
  const value = property.toJSON()[3] as string | string[];
  return JSON.stringify(pad(Array.isArray(value) ? value : ['', '', value], 7));
}

const entries = (c: Card, name: string, value: (p: ReturnType<Card['getAllProperties']>[number]) => string, kind: (t: string[]) => number) =>
  c.getAllProperties(name).map((property) => ({ property, value: value(property), kind: kind(types(property)) })).filter((e) => e.value);

function birthdayOf(c: Card): string {
  const value = val(c, 'bday');
  const full = /^\d{4}-\d\d-\d\d/.exec(value)?.[0];
  const yearless = /^--(\d\d)-?(\d\d)/.exec(value);
  return full ?? (yearless ? `--${yearless[1]}-${yearless[2]}` : '');
}

const lists = {
  phones: (c: Card) => entries(c, 'tel', (p) => telephone(p.getFirstValue()), phoneKind),
  emails: (c: Card) => entries(c, 'email', (p) => String(p.getFirstValue() ?? ''), placeKind),
  addresses: (c: Card) => entries(c, 'adr', addressParts, placeKind).filter((e) => (JSON.parse(e.value) as string[]).some(Boolean)),
  websites: (c: Card) => entries(c, 'url', (p) => String(p.getFirstValue() ?? ''), () => 7),
};
const plain = (list: Entry[]) => list.map(({ value, kind }) => ({ value, kind }));

function fieldsOf(c: Card): Fields {
  return {
    name: pad(structured(c, 'n'), 5),
    displayName: val(c, 'fn'),
    company: structured(c, 'org')[0] ?? '',
    title: val(c, 'title'),
    phones: plain(lists.phones(c)),
    emails: plain(lists.emails(c)),
    addresses: plain(lists.addresses(c)),
    websites: plain(lists.websites(c)),
    birthday: birthdayOf(c),
    note: val(c, 'note'),
  };
}

function photoOf(c: Card): string | null {
  const value = c.getFirstProperty('photo')?.toJSON()[3];
  if (typeof value !== 'string') return null;
  const base64 = value.replace(/^data:[^,]*;base64,/i, '').replace(/\s/g, '');
  return base64.length > 0 && base64.length < MAX_PHOTO && /^[A-Za-z0-9+/]+=*$/.test(base64) ? base64 : null;
}

export function toPhoneContact(data: string): ContactRow[] {
  const c = card(data);
  const fields = fieldsOf(c);
  const [family, given, middle, prefix, suffix] = fields.name;
  const display = fields.displayName || [given, family].filter(Boolean).join(' ') || fields.company || fields.emails[0]?.value || '';
  const rows: ContactRow[] = [{ mimetype: NAME, data1: display, data2: given, data3: family, data4: prefix, data5: middle, data6: suffix }];
  for (const { value, kind } of fields.phones) rows.push({ mimetype: PHONE, data1: value, data2: kind });
  for (const { value, kind } of fields.emails) rows.push({ mimetype: EMAIL, data1: value, data2: kind });
  if (fields.company || fields.title) rows.push({ mimetype: ORGANIZATION, data1: fields.company, data2: 1, data4: fields.title });
  for (const { value, kind } of fields.addresses) {
    const [box, extended, street, city, region, postcode, country] = JSON.parse(value) as string[];
    rows.push({ mimetype: ADDRESS, data2: kind, data4: street, data5: box, data6: extended, data7: city, data8: region, data9: postcode, data10: country });
  }
  for (const { value, kind } of fields.websites) rows.push({ mimetype: WEBSITE, data1: value, data2: kind });
  if (fields.birthday) rows.push({ mimetype: EVENT, data1: fields.birthday, data2: BIRTHDAY });
  if (fields.note) rows.push({ mimetype: NOTE, data1: fields.note });
  const photo = photoOf(c);
  if (photo) rows.push({ mimetype: PHOTO, data15: { base64: photo } });
  return rows;
}

function fieldsOfRows(rows: ContactRow[]): Fields {
  const all = (mimetype: string) => rows.filter((row) => row.mimetype === mimetype);
  const text = (row: ContactRow | undefined, column: string) => String(row?.[column] ?? '').trim();
  const list = (mimetype: string, value: (row: ContactRow) => string, kinds: number[], other: number) =>
    all(mimetype)
      .map((row) => ({ value: value(row), kind: kinds.includes(Number(row.data2)) ? Number(row.data2) : other }))
      .filter((entry) => entry.value);
  const [name] = all(NAME);
  const [organization] = all(ORGANIZATION);
  return {
    name: ['data3', 'data2', 'data5', 'data4', 'data6'].map((column) => text(name, column)),
    displayName: text(name, 'data1'),
    company: text(organization, 'data1'),
    title: text(organization, 'data4'),
    phones: list(PHONE, (row) => text(row, 'data1'), Object.keys(PHONE_TYPES).map(Number), 7),
    emails: list(EMAIL, (row) => text(row, 'data1'), [1, 2], 3),
    addresses: list(
      ADDRESS,
      (row) => {
        const parts = ['data5', 'data6', 'data4', 'data7', 'data8', 'data9', 'data10'].map((column) => text(row, column));
        // Some apps only fill in the address as one text.
        if (!parts.some(Boolean)) parts[2] = text(row, 'data1');
        return parts.some(Boolean) ? JSON.stringify(parts) : '';
      },
      [1, 2],
      3,
    ),
    websites: list(WEBSITE, (row) => text(row, 'data1'), [], 7),
    birthday: text(all(EVENT).find((row) => Number(row.data2) === BIRTHDAY), 'data1').slice(0, 10),
    note: text(all(NOTE)[0], 'data1'),
  };
}

type ListName = keyof typeof lists;
const LISTS: Record<ListName, { property: string; types: Record<number, string[]> }> = {
  phones: { property: 'tel', types: PHONE_TYPES },
  emails: { property: 'email', types: PLACE },
  addresses: { property: 'adr', types: PLACE },
  websites: { property: 'url', types: {} },
};

function merge(c: Card, phone: Fields): boolean {
  const server = fieldsOf(c);
  let changed = false;
  const change = (differs: boolean, apply: () => void) => {
    if (!differs) return;
    apply();
    changed = true;
  };
  const text = (name: string, from: string, to: string) =>
    change(from.trim() !== to, () => (to ? c.updatePropertyWithValue(name, to) : void c.removeAllProperties(name)));

  const label = phone.displayName || phone.name.filter(Boolean).join(' ') || phone.company || phone.emails[0]?.value || phone.phones[0]?.value || '';
  // Android splits a lone display name into parts by itself; that is not an edit.
  const renamed = server.displayName.trim() !== phone.displayName || (server.name.some(Boolean) && server.name.some((part, i) => part.trim() !== phone.name[i]));
  change(renamed && !!label, () => {
    c.updatePropertyWithValue('n', phone.name);
    c.updatePropertyWithValue('fn', label);
  });
  change(server.company.trim() !== phone.company, () => {
    const parts = structured(c, 'org');
    parts[0] = phone.company;
    if (parts.some(Boolean)) c.updatePropertyWithValue('org', parts);
    else c.removeAllProperties('org');
  });
  text('title', server.title, phone.title);
  text('note', server.note, phone.note);
  change(server.birthday !== phone.birthday, () => {
    c.removeAllProperties('bday');
    if (!phone.birthday) return;
    if (!/^(\d{4}-|--)\d\d-\d\d$/.test(phone.birthday)) throw new Error('Invalid birthday.');
    const property = new ICAL.Property('bday');
    property.resetType(phone.birthday.startsWith('--') ? 'text' : 'date');
    property.setValue(phone.birthday);
    c.addProperty(property);
  });
  for (const name of Object.keys(LISTS) as ListName[]) {
    const { property: key, types: kinds } = LISTS[name];
    const normal = (entry: Entry) => JSON.stringify([entry.value.trim(), entry.kind === 17 ? 2 : entry.kind]);
    // Unchanged entries keep their property, with any parameters Android does not know.
    const left = lists[name](c);
    const added = phone[name].filter((entry) => {
      const index = left.findIndex((existing) => normal(existing) === normal(entry));
      if (index >= 0) left.splice(index, 1);
      return index < 0;
    });
    for (const { property } of left) c.removeProperty(property);
    for (const entry of added) {
      const property = new ICAL.Property(key, c);
      if (kinds[entry.kind]) property.setParameter('type', kinds[entry.kind]);
      property.setValue(name === 'addresses' ? JSON.parse(entry.value) : entry.value);
      c.addProperty(property);
    }
    changed ||= left.length > 0 || added.length > 0;
  }
  return changed;
}

/** The server's vCard with the phone's changes; the same string when there are none. */
export function mergePhoneContact(data: string, rows: ContactRow[]): string {
  const c = card(data);
  return merge(c, fieldsOfRows(rows)) ? c.toString() : data;
}

/** A contact created on the phone. */
export function newPhoneContact(rows: ContactRow[], uid: string): string {
  const c = new ICAL.Component('vcard');
  c.addPropertyWithValue('version', '3.0');
  c.addPropertyWithValue('uid', uid);
  merge(c, fieldsOfRows(rows));
  if (!c.hasProperty('fn')) c.addPropertyWithValue('fn', '-');
  if (!c.hasProperty('n')) c.addPropertyWithValue('n', ['', '', '', '', '']);
  return c.toString();
}
