import type { ContactFields } from '../types';
import { parseVCard, saveVCard } from '../utils/vcard';

const raw =
  'BEGIN:VCARD\r\nVERSION:3.0\r\nUID:id-1\r\nN:Family;Given;Middle;Dr.;III\r\nFN:Dr. Given Family\r\nORG:Lab;Department\r\n' +
  'item1.EMAIL;TYPE=HOME:one@example.test\r\nEMAIL;TYPE=WORK:two@example.test\r\nADR;TYPE=HOME:PO;Building;Street;City;State;ZIP;Country\r\n' +
  'NOTE:Line\\none with\\, punctuation\r\nX-UNKNOWN:保\r\n 存\r\nEND:VCARD';

describe('contacts', () => {
  it('preserves everything the form does not show', () => {
    const before = parseVCard(raw);
    expect(before.notes).toBe('Line\none with, punctuation');
    expect(before.emails).toEqual(['one@example.test', 'two@example.test']);
    const data = saveVCard({ ...before, email: 'updated@example.test', city: 'New; City', company: 'New Lab' }, '', raw);
    expect(data).toContain('FN:Dr. Given Family');
    expect(data).toContain('EMAIL;TYPE=WORK:two@example.test');
    expect(data).toContain('X-UNKNOWN:保存');
    expect(data).toContain('ORG:New Lab;Department');
    expect(parseVCard(data)).toMatchObject({ uid: 'id-1', email: 'updated@example.test', city: 'New; City', country: 'Country' });
  });

  it('creates contacts and validates them', () => {
    const empty: ContactFields = {
      firstName: '', lastName: '', email: '', phone: '', company: '', title: '',
      birthday: '', address: '', city: '', country: '', website: '', notes: '',
    };
    expect(parseVCard(saveVCard({ ...empty, firstName: 'Zoë', birthday: '2000-12-10' }, 'n'))).toMatchObject({
      uid: 'n',
      displayName: 'Zoë',
      birthday: '2000-12-10',
    });
    expect(() => saveVCard(empty, 'n')).toThrow();
    expect(() => saveVCard({ ...empty, firstName: 'a', birthday: '10.12.2000' }, 'n')).toThrow(/birthday/);
  });
});
