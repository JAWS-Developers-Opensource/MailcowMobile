/**
 * vCard handling, ported from MailcowClient (src/electron/core/vcard.ts).
 * Edits are applied to the original card so unknown properties survive.
 */

import ICAL from 'ical.js';
import type { ContactFields } from '../types';

export function card(data: string) {
  if (typeof data !== 'string' || data.length > 2_000_000) throw new Error('Invalid or oversized vCard.');
  const c = new ICAL.Component(ICAL.parse(data));
  if (c.name !== 'vcard' || !['3.0', '4.0'].includes(String(c.getFirstPropertyValue('version')))) throw new Error('Expected a vCard 3.0 or 4.0 contact.');
  return c;
}
export type Card = ReturnType<typeof card>;
export const val = (c: Card, name: string) => String(c.getFirstPropertyValue(name) ?? '');
export const structured = (c: Card, name: string): string[] => {
  const v = c.getFirstProperty(name)?.toJSON()[3];
  return Array.isArray(v) ? v.slice() : v ? [String(v)] : [];
};
export function parseVCard(data: string) {
  const c = card(data), n = structured(c, 'n'), adr = structured(c, 'adr'), fn = val(c, 'fn');
  const firstName = n[1] ?? fn.split(' ')[0] ?? '', lastName = n[0] ?? fn.split(' ').slice(1).join(' ');
  const all = (name: string) => c.getAllProperties(name).map(p => String(p.getFirstValue() ?? '')).filter(Boolean);
  const emails = all('email'), phones = all('tel');
  return { uid: val(c, 'uid'), displayName: fn || `${firstName} ${lastName}`.trim(),
    firstName, lastName, emails, phones, email: emails[0] ?? '', phone: phones[0] ?? '', company: structured(c, 'org')[0] ?? '',
    notes: val(c, 'note'), title: val(c, 'title'), birthday: val(c, 'bday'), address: adr[2] ?? '', city: adr[3] ?? '',
    country: adr[6] ?? '', website: val(c, 'url') };
}

export function saveVCard(fields: ContactFields, uid: string, original?: string) {
  const c = original ? card(original) : new ICAL.Component('vcard');
  if (!original) {
    c.addPropertyWithValue('version', '3.0');
    c.addPropertyWithValue('uid', uid);
  }
  if (!fields.firstName?.trim() && !fields.lastName?.trim() && !fields.email?.trim()) throw new Error('Provide a contact name or email.');
  const old = original ? parseVCard(original) : undefined;
  const updateStructured = (name: string, length: number, patch: Record<number, string>) => {
    const parts = structured(c, name);
    while (parts.length < length) parts.push('');
    Object.assign(parts, patch);
    c.updatePropertyWithValue(name, parts);
  };
  if (!old || old.firstName !== fields.firstName || old.lastName !== fields.lastName) {
    updateStructured('n', 5, { 0: fields.lastName, 1: fields.firstName });
    c.updatePropertyWithValue('fn', `${fields.firstName} ${fields.lastName}`.trim() || fields.email);
  }
  if (fields.company !== undefined && (old?.company ?? '') !== fields.company) updateStructured('org', 1, { 0: fields.company });
  const adr: Record<number, string> = {};
  for (const [field, i] of [['address', 2], ['city', 3], ['country', 6]] as const) {
    if (fields[field] !== undefined && (old?.[field] ?? '') !== fields[field]) adr[i] = fields[field]!;
  }
  if (Object.keys(adr).length) updateStructured('adr', 7, adr);
  for (const [field, key] of [['email', 'email'], ['phone', 'tel'], ['notes', 'note'], ['title', 'title'], ['website', 'url'], ['birthday', 'bday']] as const) {
    const v = fields[field];
    if (v === undefined || v === (old?.[field] ?? '')) continue;
    if (!v) { c.removeProperty(key); continue; }
    if (key === 'bday') {
      if (!/^\d{4}-\d\d-\d\d$/.test(v)) throw new Error('Invalid birthday.');
      const p = c.getFirstProperty(key) ?? c.addProperty(new ICAL.Property(key));
      p.resetType('date');
      p.setValue(v);
    } else c.updatePropertyWithValue(key, v);
  }
  return c.toString();
}
