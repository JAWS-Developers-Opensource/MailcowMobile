import { Colors } from '../constants/Colors';
import type { Email } from '../types';
import { htmlToText, readerDocument, sanitizeHtml } from '../utils/html';
import { initials, responseSeed, threadMessages } from '../utils/mail';

const mail = (changes: Partial<Email>): Email => ({
  id: changes.messageId ?? 'x',
  uid: 1,
  folder: 'INBOX',
  subject: 'Topic',
  from: { name: 'Ann', address: 'ann@x.test' },
  to: [{ address: 'Me@x.test' }, { address: 'bob@x.test' }],
  cc: [{ address: 'cy@x.test' }, { address: 'ann@x.test' }],
  date: '2026-03-01T09:00:00Z',
  bodyText: 'hello\nthere',
  isRead: true,
  isFlagged: false,
  hasAttachments: false,
  ...changes,
});

describe('untrusted HTML', () => {
  it('drops scripts, resources and every attribute', () => {
    const html = sanitizeHtml(
      '<p onclick="x()" style="background:url(http://t.test)">Hi <img src=http://t.test/1><a href="javascript:1">link</a></p>' +
        '<script>alert(1)</script><style>p{}</style><iframe src=x>in</iframe><svg><style></style><p>no</p></svg><b>&lt;img&gt;</b>',
    );
    expect(html).toBe('<p>Hi link</p><b>&lt;img&gt;</b>');
  });

  it('cannot escape the reader document', () => {
    const page = readerDocument('</body></html><meta http-equiv="refresh" content="0;url=http://t.test"><base href=x>ok', Colors.light);
    expect(page).toContain("default-src 'none'");
    expect(page).not.toContain('refresh');
    expect(page).not.toContain('<base');
  });

  it('converts HTML to readable text', () => {
    expect(htmlToText('<style>x</style><p>One<br>two</p><ul><li>a<li>b</ul>')).toBe('One\ntwo\n\n• a\n• b');
  });
});

describe('responses', () => {
  it('replies to the sender only, quoting the text', () => {
    const seed = responseSeed('reply', mail({ messageId: '<m@x>', references: ['<r@x>'] }), 'me@x.test', 'en');
    expect(seed.to?.map((a) => a.address)).toEqual(['ann@x.test']);
    expect(seed.cc).toEqual([]);
    expect(seed.subject).toBe('Re: Topic');
    expect(seed.bodyText).toContain('> hello\n> there');
    expect(seed.references).toEqual(['<r@x>', '<m@x>']);
  });

  it('replies to all without the own address or duplicates', () => {
    const seed = responseSeed('replyAll', mail({}), 'me@x.test', 'en');
    expect(seed.to?.map((a) => a.address)).toEqual(['ann@x.test', 'bob@x.test']);
    expect(seed.cc?.map((a) => a.address)).toEqual(['cy@x.test']);
  });

  it('threads by identifiers, not by subject', () => {
    const groups = threadMessages([
      mail({ messageId: '<3@x>', references: ['<1@x>', '<2@x>'] }),
      mail({ messageId: '<other@x>' }),
      mail({ messageId: '<1@x>' }),
    ]);
    expect(groups.map((g) => g.map((m) => m.messageId))).toEqual([['<3@x>', '<1@x>'], ['<other@x>']]);
  });

  it('computes initials', () => {
    expect(initials('Anna Maria Rossi')).toBe('AR');
    expect(initials('info@x.test')).toBe('I');
  });
});
