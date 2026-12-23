import { decodeCharset, utf8ToBinary } from '../utils/bytes';
import {
  buildMessage,
  decodeWords,
  encodeQuotedPrintable,
  parseAddresses,
  parseMessage,
  safeFilename,
  type OutgoingMessage,
} from '../utils/mime';

const message: OutgoingMessage = {
  from: { address: 'me@example.test' },
  to: [{ name: 'Jörg, "J" Müller', address: 'j@example.test' }],
  bcc: [{ address: 'hidden@example.test' }],
  subject: 'Grüße à tous 🐮 '.repeat(8).trim(),
  text: 'perché €\n.dot\ntrailing ',
  messageId: '<id@example.test>',
};

describe('composition', () => {
  it('round-trips Unicode headers, text and attachments', () => {
    const parsed = parseMessage(
      buildMessage({
        ...message,
        attachments: [{ filename: 'relazione è.pdf', contentType: 'application/pdf', size: 3, content: 'AAEC' }],
      }),
    );
    expect(decodeWords(parsed.header('subject'))).toBe(message.subject);
    expect(parseAddresses(parsed.header('to'))[0].address).toBe('j@example.test');
    expect(parsed.text).toBe(message.text.replace(/\n/g, '\r\n'));
    expect(parsed.attachments).toEqual([{ filename: 'relazione è.pdf', contentType: 'application/pdf', size: 3, content: 'AAEC' }]);
  });

  it('writes Bcc only on request', () => {
    expect(buildMessage(message)).not.toContain('hidden@');
    expect(buildMessage(message, { includeBcc: true })).toContain('Bcc: hidden@example.test');
  });

  it('does not let header values start new headers', () => {
    const source = buildMessage({ ...message, subject: 'x\r\nBcc: victim@example.test', bcc: [] });
    expect(source).not.toMatch(/^Bcc:/m);
    expect(() => buildMessage({ ...message, to: [{ address: 'a@b.test>\r\nBcc: v@b.test' }] })).toThrow();
  });

  it('wraps quoted-printable without splitting an escape', () => {
    const lines = encodeQuotedPrintable('ü'.repeat(200)).split('\r\n');
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(76);
    for (const line of lines) expect(line).toMatch(/^(=[0-9A-F]{2})*=?$/);
  });
});

describe('parsing', () => {
  it('decodes a character split over two encoded words', () => {
    expect(decodeWords('=?UTF-8?Q?perch=C3?= =?UTF-8?Q?=A9?= ok')).toBe('perché ok');
  });

  it('decodes legacy charsets', () => {
    expect(decodeCharset('caff\xe8 \x80', 'windows-1252')).toBe('caffè €');
    expect(decodeCharset('\xe8', 'x-unknown')).toBe('è');
  });

  it('reads nested multiparts and prefers no attachment for inline text', () => {
    const raw = [
      'Content-Type: multipart/mixed; boundary="o"',
      '',
      '--o',
      'Content-Type: multipart/alternative; boundary=i',
      '',
      '--i',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      btoa(utf8ToBinary('però')),
      '--i',
      'Content-Type: text/html; charset=iso-8859-1',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      '<p>per=F2</p>',
      '--i--',
      '--o',
      "Content-Disposition: attachment; filename*0*=UTF-8''na%C3%AF; filename*1=ve.txt",
      'Content-Type: text/plain',
      '',
      'hi',
      '--o--',
    ].join('\r\n');
    const parsed = parseMessage(raw);
    expect(parsed.text).toBe('però');
    expect(parsed.html).toBe('<p>però</p>');
    expect(parsed.attachments).toEqual([{ filename: 'naïve.txt', contentType: 'text/plain', size: 2, content: btoa('hi') }]);
  });

  it('keeps attachment names inside the cache directory', () => {
    expect(safeFilename('../../etc/passwd')).not.toContain('/');
    expect(safeFilename('..')).toBe('_');
  });

  it('splits addresses with quoted commas and groups of separators', () => {
    expect(parseAddresses('"Rossi, Anna" <a@x.test>, b@x.test; ')).toEqual([
      { name: 'Rossi, Anna', address: 'a@x.test' },
      { address: 'b@x.test' },
    ]);
  });
});
