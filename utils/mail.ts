/** Mail presentation helpers, ported from the desktop client's messagePresentation.ts. */

import type { ComposeEmailPayload, Email, EmailAddress } from '../types';
import { htmlToText } from './html';
import { formatAddress } from './mime';

export function senderName({ name, address }: EmailAddress): string {
  return name?.trim() || address;
}

export function initials(name: string): string {
  const words = name.split('@')[0].trim().split(/\s+/);
  const first = Array.from(words[0] ?? '')[0] ?? '';
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? '') : '';
  return `${first}${last}`.toUpperCase() || '•';
}

export function humanSize(bytes: number, language: string): string {
  const [size, unit] = bytes >= 1048576 ? [bytes / 1048576, 'MB'] : bytes >= 1024 ? [bytes / 1024, 'kB'] : [bytes, 'B'];
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(size)} ${unit}`;
}

export function messageDate(raw: string, language: string, full = false): string {
  const date = new Date(raw);
  if (!Number.isFinite(date.valueOf())) return '';
  const now = new Date();
  const time = { hour: 'numeric', minute: '2-digit' } as const;
  const day = { month: 'short', day: 'numeric' } as const;
  const year = { year: 'numeric' } as const;
  const options = full
    ? { ...day, ...year, ...time }
    : date.toDateString() === now.toDateString()
      ? time
      : date.getFullYear() === now.getFullYear()
        ? day
        : { ...day, ...year };
  return new Intl.DateTimeFormat(language, options).format(date);
}

export function bodyAsText(email: Email): string {
  return email.bodyText?.trim() ? email.bodyText : htmlToText(email.bodyHtml ?? '');
}

export type ComposeSeed = Partial<ComposeEmailPayload> & {
  /** Draft being edited; replaced when saved and removed once sent. */
  draft?: Email;
  /** Message to mark as answered once the reply is sent. */
  answered?: Email;
};

export function responseSeed(kind: 'reply' | 'replyAll' | 'forward', mail: Email, own: string, language: string): ComposeSeed {
  const subject = mail.subject;
  const date = messageDate(mail.date, language, true);
  const text = bodyAsText(mail).trimEnd();
  if (kind === 'forward') {
    const summary = [formatAddress(mail.from), date, subject].filter(Boolean).join('\n');
    return {
      subject: /^(fwd?|wg):/i.test(subject) ? subject : `Fwd: ${subject}`,
      bodyText: `\n\n----------\n${summary}\n\n${text}`,
      attachments: mail.attachments,
    };
  }
  const seen = new Set([own.trim().toLowerCase()]);
  const fresh = (list: EmailAddress[]) =>
    list.filter(({ address }) => {
      const key = address.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const to = fresh(mail.replyTo?.length ? mail.replyTo : [mail.from]);
  if (kind === 'replyAll' || !to.length) to.push(...fresh(mail.to));
  return {
    to,
    cc: kind === 'replyAll' ? fresh(mail.cc ?? []) : [],
    subject: /^(re|aw):/i.test(subject) ? subject : `Re: ${subject}`,
    bodyText: `\n\n${formatAddress(mail.from)} · ${date}\n${text.split('\n').map((line) => `> ${line}`).join('\n')}`,
    inReplyTo: mail.messageId,
    references: [...new Set([...(mail.references ?? []), ...(mail.messageId ? [mail.messageId] : [])])].slice(-100),
    answered: mail,
  };
}

/** Thread only by mail identifiers; equal subjects alone do not imply a conversation. */
export function threadMessages(messages: Email[]): Email[][] {
  const parents = new Map<string, string>();
  const root = (key: string) => {
    let current = key;
    while (parents.has(current)) current = parents.get(current)!;
    if (current !== key) parents.set(key, current);
    return current;
  };
  const id = (m: Email) => m.messageId || m.id;
  for (const m of messages) {
    const key = root(id(m));
    for (const ref of [...(m.references ?? []), m.inReplyTo]) {
      if (!ref) continue;
      const parent = root(ref);
      if (parent !== key) parents.set(parent, key);
    }
  }
  const groups = new Map<string, Email[]>();
  for (const m of messages) {
    const key = root(id(m));
    const group = groups.get(key);
    if (group) group.push(m);
    else groups.set(key, [m]);
  }
  return [...groups.values()];
}
