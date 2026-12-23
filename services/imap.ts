/** Mailbox operations for one account over a pooled IMAP connection. */

import type { Email, EmailAddress, EmailFolder, EmailPage, FolderRole, MailcowAccount, MailSearch } from '../types';
import { decodeHeader, parseAddresses, parseMessage } from '../utils/mime';
import { utf8ToBinary } from '../utils/bytes';
import { decodeMailbox, encodeMailbox, ImapClient, pairs, parseValues, quote, type ImapValue } from './ImapClient';

const MAX_MESSAGE_BYTES = 40 * 1024 * 1024;
const IDLE_LIMIT = 60_000;
const SUMMARY =
  '(UID FLAGS INTERNALDATE ENVELOPE BODYSTRUCTURE BODY.PEEK[HEADER.FIELDS (REFERENCES)])';

const ROLES: Record<string, FolderRole> = {
  '\\SENT': 'sent',
  '\\DRAFTS': 'drafts',
  '\\TRASH': 'trash',
  '\\ARCHIVE': 'archive',
  '\\JUNK': 'junk',
};
const FALLBACK_NAMES: Record<FolderRole, string[]> = {
  inbox: ['inbox'],
  sent: ['sent', 'sent items', 'sent messages'],
  drafts: ['drafts', 'draft'],
  trash: ['trash', 'deleted items', 'deleted messages'],
  archive: ['archive', 'archives'],
  junk: ['junk', 'spam', 'junk email'],
};

interface Session {
  client: ImapClient | null;
  password: string;
  usedAt: number;
  queue: Promise<unknown>;
}
const sessions = new Map<string, Session>();

/** Close on sign-out; running operations fail rather than crossing accounts. */
export function closeMailSession(accountId: string) {
  sessions.get(accountId)?.client?.close();
  sessions.delete(accountId);
}

function text(value: ImapValue | undefined): string {
  return typeof value === 'string' ? value : '';
}

function addresses(value: ImapValue | undefined): EmailAddress[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!Array.isArray(entry) || !entry[2] || !entry[3]) return [];
    const name = decodeHeader(text(entry[0]));
    const address = `${text(entry[2])}@${text(entry[3])}`;
    return [name ? { name, address } : { address }];
  });
}

function hasAttachment(structure: ImapValue | undefined): boolean {
  if (!Array.isArray(structure)) return false;
  return structure.some((item) =>
    Array.isArray(item) ? hasAttachment(item) : typeof item === 'string' && item.toLowerCase() === 'attachment',
  );
}

function isoDate(...candidates: string[]): string {
  for (const value of candidates) {
    // INTERNALDATE is "17-Jul-1996 02:44:25 -0700"; Hermes only parses it with spaces.
    const date = new Date(value.trim().replace(/^(\d{1,2})-(\w{3})-(\d{4})/, '$1 $2 $3').replace(/\s*\([^)]*\)$/, ''));
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return '';
}

export function toSummary(data: Map<string, ImapValue>, folder: string, uidValidity: string): Email {
  const envelope = data.get('ENVELOPE');
  const env = Array.isArray(envelope) ? envelope : [];
  const flags = (Array.isArray(data.get('FLAGS')) ? (data.get('FLAGS') as ImapValue[]) : []).map((f) => text(f).toLowerCase());
  const uid = Number(data.get('UID'));
  return {
    id: `${folder}:${uid}`,
    uid,
    folder,
    uidValidity,
    date: isoDate(text(env[0]), text(data.get('INTERNALDATE'))),
    subject: decodeHeader(text(env[1])),
    from: addresses(env[2])[0] ?? { address: '' },
    replyTo: addresses(env[4]),
    to: addresses(env[5]),
    cc: addresses(env[6]),
    bcc: addresses(env[7]),
    inReplyTo: text(env[8]) || undefined,
    messageId: text(env[9]) || undefined,
    references: text(data.get('BODY[HEADER.FIELDS (REFERENCES)]')).match(/<[^<>\s]+>/g) ?? [],
    isRead: flags.includes('\\seen'),
    isFlagged: flags.includes('\\flagged'),
    hasAttachments: hasAttachment(data.get('BODYSTRUCTURE')),
  };
}

export class ImapService {
  constructor(
    private readonly account: MailcowAccount,
    private readonly password: string,
  ) {}

  private async open(): Promise<ImapClient> {
    const client = await ImapClient.connect(this.account.imapHost, this.account.imapPort);
    try {
      await client.login(this.account.username, this.password);
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  /** Operations of one account run one after another on a shared connection. */
  private run<T>(operation: (client: ImapClient) => Promise<T>): Promise<T> {
    let session = sessions.get(this.account.id);
    if (!session || session.password !== this.password) {
      session?.client?.close();
      session = { client: null, password: this.password, usedAt: 0, queue: Promise.resolve() };
      sessions.set(this.account.id, session);
    }
    const current = session;
    const result = current.queue.then(async () => {
      if (sessions.get(this.account.id) !== current) throw new Error('This account was signed out');
      // Mobile networks drop idle connections silently, so do not trust an old one.
      if (current.client && (!current.client.usable || Date.now() - current.usedAt > IDLE_LIMIT)) {
        current.client.close();
        current.client = null;
      }
      const client = (current.client ??= await this.open());
      if (sessions.get(this.account.id) !== current) {
        client.close();
        throw new Error('This account was signed out');
      }
      try {
        return await operation(client);
      } finally {
        current.usedAt = Date.now();
      }
    });
    current.queue = result.catch(() => undefined);
    return result;
  }

  private inFolder<T>(folder: string, operation: (client: ImapClient) => Promise<T>, uidValidity?: string): Promise<T> {
    return this.run(async (client) => {
      const state = await client.select(folder);
      if (uidValidity && state.uidValidity !== uidValidity) {
        throw new Error('This folder changed on the server. Refresh the message list before continuing.');
      }
      return operation(client);
    });
  }

  /** Sign in on a separate connection without touching the pool. */
  async verifyCredentials(): Promise<void> {
    (await this.open()).close();
  }

  private async listFolders(client: ImapClient, counts: boolean): Promise<EmailFolder[]> {
    const extended = client.has('LIST-STATUS') && client.has('SPECIAL-USE');
    const returns = counts ? 'RETURN (SPECIAL-USE STATUS (MESSAGES UNSEEN))' : 'RETURN (SPECIAL-USE)';
    const { untagged } = await client.command('LIST', '""', '"*"', ...(extended ? [returns] : []));
    const folders: EmailFolder[] = [];
    const status = new Map<string, Map<string, ImapValue>>();
    const readStatus = (values: ImapValue[]) => status.set(text(values[2]), pairs(values[3]));
    for (const response of untagged) {
      const values = parseValues(response.parts);
      if (text(values[1]).toUpperCase() === 'STATUS') readStatus(values);
      if (text(values[1]).toUpperCase() !== 'LIST') continue;
      const flags = (Array.isArray(values[2]) ? values[2] : []).map((f) => text(f).toUpperCase());
      if (flags.includes('\\NOSELECT') || flags.includes('\\NONEXISTENT')) continue;
      const path = decodeMailbox(text(values[4]));
      const delimiter = text(values[3]);
      folders.push({
        path,
        delimiter,
        name: (delimiter ? path.split(delimiter).pop() : path) || path,
        role: path.toUpperCase() === 'INBOX' ? 'inbox' : flags.map((f) => ROLES[f]).find(Boolean),
        unreadCount: 0,
        totalCount: 0,
      });
    }
    for (const role of Object.keys(FALLBACK_NAMES) as FolderRole[]) {
      if (folders.some((f) => f.role === role)) continue;
      const match = folders.find((f) => !f.role && FALLBACK_NAMES[role].includes(f.path.toLowerCase()));
      if (match) match.role = role;
    }
    if (!counts) return folders;
    for (const folder of folders) {
      const encoded = encodeMailbox(folder.path);
      if (!extended) {
        const result = await client.command('STATUS', quote(encoded), '(MESSAGES UNSEEN)').catch(() => null);
        for (const r of result?.untagged ?? []) {
          const values = parseValues(r.parts);
          if (text(values[1]).toUpperCase() === 'STATUS') readStatus(values);
        }
      }
      const found = status.get(encoded);
      folder.unreadCount = Number(found?.get('UNSEEN') ?? 0);
      folder.totalCount = Number(found?.get('MESSAGES') ?? 0);
    }
    return folders;
  }

  getFolders(): Promise<EmailFolder[]> {
    return this.run((client) => this.listFolders(client, true));
  }

  private async roleFolder(client: ImapClient, role: FolderRole): Promise<string> {
    const folder = (await this.listFolders(client, false)).find((f) => f.role === role);
    if (!folder) throw new Error(`The server does not provide a ${role} folder. Configure it in Mailcow webmail.`);
    return folder.path;
  }

  /** Newest first. Searches bounded UID windows, so an empty page can still have a continuation. */
  getEmails(
    folder: string,
    options: { limit?: number; beforeUid?: number; uidValidity?: string; search?: MailSearch } = {},
  ): Promise<EmailPage> {
    const { limit = 40, search = {} } = options;
    const criteria = [
      ...(search.unread ? ['UNSEEN'] : []),
      ...(search.flagged ? ['FLAGGED'] : []),
      ...(['text', 'from', 'subject'] as const).flatMap((key) =>
        search[key]?.trim() ? [key.toUpperCase(), quote(utf8ToBinary(search[key]!.trim()))] : [],
      ),
    ];
    return this.inFolder(
      folder,
      async (client) => {
        const { uidNext, uidValidity, exists } = client.selected!;
        let upper = exists ? Math.min(uidNext, options.beforeUid ?? uidNext) - 1 : 0;
        const selected: number[] = [];
        for (let window = 0; window < 5 && upper >= 1 && selected.length < limit; window++) {
          const lower = Math.max(1, upper - 1999);
          const found = (await client.search(`UID ${lower}:${upper}`, ...criteria))
            .filter((uid) => uid >= lower && uid <= upper)
            .sort((a, b) => b - a);
          selected.push(...found.slice(0, limit - selected.length));
          upper = selected.length === limit ? selected[limit - 1] - 1 : lower - 1;
        }
        const rows = await client.fetch(selected, SUMMARY);
        return {
          emails: rows.map((row) => toSummary(row, folder, uidValidity)).sort((a, b) => b.uid - a.uid),
          uidValidity,
          nextBeforeUid: upper >= 1 ? upper + 1 : undefined,
        };
      },
      options.uidValidity,
    );
  }

  /** Full message. Reading marks it as seen, except for drafts. */
  getEmail(folder: string, uid: number, uidValidity?: string, markSeen = true): Promise<Email> {
    return this.inFolder(
      folder,
      async (client) => {
        const [size] = await client.fetch([uid], '(UID RFC822.SIZE)');
        if (!size) throw new Error('Message not found');
        if (Number(size.get('RFC822.SIZE')) > MAX_MESSAGE_BYTES) throw new Error('Message exceeds the 40 MB viewing limit');
        const [row] = await client.fetch([uid], '(UID FLAGS INTERNALDATE ENVELOPE BODY.PEEK[])');
        if (!row) throw new Error('Message not found');
        const summary = toSummary(row, folder, client.selected!.uidValidity);
        const parsed = parseMessage(text(row.get('BODY[]')));
        if (markSeen && !summary.isRead) await client.store([uid], '\\Seen', true);
        const bcc = parseAddresses(decodeHeader(parsed.header('bcc')));
        return {
          ...summary,
          isRead: markSeen || summary.isRead,
          references: parsed.header('references').match(/<[^<>\s]+>/g) ?? [],
          bcc,
          bodyText: parsed.text,
          bodyHtml: parsed.html,
          rawHeaders: parsed.rawHeaders,
          attachments: parsed.attachments,
          hasAttachments: parsed.attachments.length > 0,
        };
      },
      uidValidity,
    );
  }

  setFlag(email: Email, flag: 'seen' | 'flagged' | 'answered', value: boolean): Promise<void> {
    const name = { seen: '\\Seen', flagged: '\\Flagged', answered: '\\Answered' }[flag];
    return this.inFolder(email.folder, (client) => client.store([email.uid], name, value), email.uidValidity);
  }

  moveEmail(email: Email, destination: string): Promise<void> {
    if (destination === email.folder) return Promise.reject(new Error('The message is already in the destination folder'));
    return this.inFolder(email.folder, (client) => client.move([email.uid], destination), email.uidValidity);
  }

  /** Move to Trash, or delete for good when `permanent`. */
  deleteEmail(email: Email, permanent: boolean): Promise<void> {
    return this.inFolder(
      email.folder,
      async (client) => {
        if (permanent) await client.expunge([email.uid]);
        else await client.move([email.uid], await this.roleFolder(client, 'trash'));
      },
      email.uidValidity,
    );
  }

  saveSentCopy(message: string): Promise<void> {
    return this.run(async (client) => {
      await client.append(await this.roleFolder(client, 'sent'), message, '\\Seen');
    });
  }

  /** Append first: the previous draft is only removed once the new copy is stored. */
  saveDraft(message: string, previous?: Email): Promise<void> {
    return this.run(async (client) => {
      await client.append(await this.roleFolder(client, 'drafts'), message, '\\Draft \\Seen');
      if (previous) {
        const state = await client.select(previous.folder);
        if (state.uidValidity === previous.uidValidity) await client.expunge([previous.uid]);
      }
    });
  }
}
