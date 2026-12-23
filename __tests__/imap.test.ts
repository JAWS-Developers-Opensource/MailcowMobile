import { decodeMailbox, encodeMailbox, pairs, parseValues } from '../services/ImapClient';
import { toSummary } from '../services/imap';
import { utf8ToBinary } from '../utils/bytes';

describe('IMAP responses', () => {
  it('parses nested lists, escapes, NIL and literals', () => {
    const values = parseValues(['* 1 FETCH (UID 7 X ("a\\"b" NIL (c)) BODY[] ', { literal: 'raw ) "(' }, ' FLAGS (\\Seen))']);
    const row = pairs(values[3]);
    expect(row.get('UID')).toBe('7');
    expect(row.get('X')).toEqual(['a"b', null, ['c']]);
    expect(row.get('BODY[]')).toBe('raw ) "(');
    expect(row.get('FLAGS')).toEqual(['\\Seen']);
  });

  it('keeps a BODY section with a header list as one name', () => {
    const row = pairs(parseValues(['(BODY[HEADER.FIELDS (REFERENCES)] ', { literal: 'References: <a@b>\r\n' }, ')'])[0]);
    expect(row.get('BODY[HEADER.FIELDS (REFERENCES)]')).toContain('<a@b>');
  });

  it('converts mailbox names to and from modified UTF-7', () => {
    for (const name of ['Entwürfe', 'R&D', '台北/日本語', 'INBOX']) expect(decodeMailbox(encodeMailbox(name))).toBe(name);
    expect(encodeMailbox('Entwürfe')).toBe('Entw&APw-rfe');
    expect(encodeMailbox('R&D')).toBe('R&-D');
  });

  it('builds a message summary', () => {
    const [list] = parseValues([
      '(UID 9 FLAGS (\\Seen \\Flagged) INTERNALDATE " 1-Mar-2026 10:00:00 +0100" ENVELOPE (NIL "=?UTF-8?Q?Perch=C3=A9?=" ((',
      { literal: utf8ToBinary('Zoë') },
      ' NIL "zoe" "x.test")) NIL NIL ((NIL NIL "me" "x.test")) NIL NIL "<p@x>" "<m@x>") BODYSTRUCTURE (("text" "plain" NIL NIL NIL "7bit" 1 1)("application" "pdf" NIL NIL NIL "base64" 9 NIL ("attachment" ("filename" "a.pdf"))) "mixed"))',
    ]);
    expect(toSummary(pairs(list), 'INBOX', '1')).toMatchObject({
      uid: 9,
      subject: 'Perché',
      from: { name: 'Zoë', address: 'zoe@x.test' },
      to: [{ address: 'me@x.test' }],
      date: '2026-03-01T09:00:00.000Z',
      isRead: true,
      isFlagged: true,
      hasAttachments: true,
      inReplyTo: '<p@x>',
      messageId: '<m@x>',
    });
  });
});
