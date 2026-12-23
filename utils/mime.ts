/** MIME parsing and composition. Input and output are binary strings (see bytes.ts). */

import { decodeBase64, decodeCharset, utf8ToBinary } from './bytes';
import type { EmailAddress, EmailAttachment } from '../types';

const MAX_DEPTH = 20;

interface HeaderValue {
  value: string;
  params: Record<string, string>;
}

export interface ParsedMessage {
  rawHeaders: string;
  header: (name: string) => string;
  text: string;
  html: string;
  attachments: EmailAttachment[];
}

function decodeQuotedPrintable(value: string, header = false): string {
  const input = header ? value.replace(/_/g, ' ') : value.replace(/[ \t]+(?=\r?\n)/g, '').replace(/=\r?\n/g, '');
  return input.replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/** Decode RFC 2047 words. Adjacent words are joined as bytes: a character may span two of them. */
export function decodeWords(value: string): string {
  const word = /=\?([^?\s]+)\?([BbQq])\?([^?]*)\?=/g;
  return value.replace(/=\?[^?\s]+\?[BbQq]\?[^?]*\?=(?:\s+=\?[^?\s]+\?[BbQq]\?[^?]*\?=)*/g, (run) => {
    let out = '';
    let pending = '';
    let charset = '';
    for (const [, label, encoding, data] of run.matchAll(word)) {
      const next = label.split('*')[0].toLowerCase();
      if (charset && next !== charset) {
        out += decodeCharset(pending, charset);
        pending = '';
      }
      charset = next;
      pending += encoding.toUpperCase() === 'B' ? decodeBase64(data) : decodeQuotedPrintable(data, true);
    }
    return out + decodeCharset(pending, charset);
  });
}

/** Header text: raw 8-bit content is treated as UTF-8, then encoded words are decoded. */
export function decodeHeader(value: string): string {
  return decodeWords(decodeCharset(value));
}

function splitHeaders(raw: string): { block: string; body: string } {
  if (/^\r?\n/.test(raw)) return { block: '', body: raw.replace(/^\r?\n/, '') };
  const match = /\r?\n\r?\n/.exec(raw);
  return match
    ? { block: raw.slice(0, match.index), body: raw.slice(match.index + match[0].length) }
    : { block: raw, body: '' };
}

function headerMap(block: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of block.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!map.has(name)) map.set(name, line.slice(colon + 1).trim());
  }
  return map;
}

function parseParams(header: string): HeaderValue {
  const first = header.indexOf(';');
  const value = (first < 0 ? header : header.slice(0, first)).trim().toLowerCase();
  const raw: Record<string, string> = {};
  const pattern = /;\s*([^\s=;]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g;
  for (const [, name, quoted, plain] of header.matchAll(pattern)) {
    raw[name.toLowerCase()] = quoted !== undefined ? quoted.replace(/\\(.)/g, '$1') : plain.trim();
  }
  // RFC 2231: name*=charset''percent-encoded, optionally split in name*0*, name*1*...
  const params: Record<string, string> = {};
  const extended = new Map<string, { index: number; encoded: boolean; value: string }[]>();
  for (const [name, content] of Object.entries(raw)) {
    const match = /^([^*]+)\*(?:(\d+)(\*)?)?$/.exec(name);
    if (!match) {
      params[name] = decodeHeader(content);
      continue;
    }
    const parts = extended.get(match[1]) ?? [];
    parts.push({ index: Number(match[2] ?? 0), encoded: match[2] === undefined || !!match[3], value: content });
    extended.set(match[1], parts);
  }
  for (const [name, parts] of extended) {
    parts.sort((a, b) => a.index - b.index);
    let charset = 'utf-8';
    let binary = '';
    parts.forEach((part, i) => {
      let content = part.value;
      if (part.encoded) {
        const prefix = i === 0 ? /^([^']*)'[^']*'/.exec(content) : null;
        if (prefix) {
          charset = prefix[1] || charset;
          content = content.slice(prefix[0].length);
        }
        content = content.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
      }
      binary += content;
    });
    params[name] = decodeCharset(binary, charset);
  }
  return { value, params };
}

function splitMultipart(body: string, boundary: string): string[] {
  const escaped = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts: string[] = [];
  let start = -1;
  for (const match of body.matchAll(new RegExp(`(?:^|\\r?\\n)--${escaped}(--)?[ \\t]*(?=\\r?\\n|$)`, 'g'))) {
    if (start >= 0) parts.push(body.slice(start, match.index));
    start = match.index + match[0].length;
    if (match[1]) return parts;
  }
  // A truncated message may lack its closing delimiter.
  if (start >= 0) parts.push(body.slice(start));
  return parts;
}

/** Strip path separators and control characters so a name is safe to write in the cache directory. */
export function safeFilename(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, '_').replace(/^\.+/, '_').trim();
  return clean.slice(-120) || 'attachment.bin';
}

export function parseMessage(raw: string): ParsedMessage {
  const { block } = splitHeaders(raw);
  const top = headerMap(block);
  const result: ParsedMessage = {
    rawHeaders: decodeCharset(block),
    header: (name) => top.get(name.toLowerCase()) ?? '',
    text: '',
    html: '',
    attachments: [],
  };
  const texts: string[] = [];
  const htmls: string[] = [];

  function walk(source: string, depth: number) {
    const { block: headerBlock, body } = splitHeaders(source);
    const headers = headerMap(headerBlock);
    const type = parseParams(headers.get('content-type') || 'text/plain');
    const disposition = parseParams(headers.get('content-disposition') ?? '');
    const encoding = (headers.get('content-transfer-encoding') ?? '').trim().toLowerCase();

    if (type.value.startsWith('multipart/') && type.params.boundary && depth < MAX_DEPTH) {
      const parts = splitMultipart(body, type.params.boundary).map((part) => part.replace(/^\r?\n/, ''));
      for (const part of parts) walk(part, depth + 1);
      return;
    }
    const filename = disposition.params.filename ?? type.params.name;
    const isText = type.value === 'text/plain' || type.value === 'text/html';
    if (isText && disposition.value !== 'attachment' && !filename) {
      const binary =
        encoding === 'base64' ? decodeBase64(body) : encoding === 'quoted-printable' ? decodeQuotedPrintable(body) : body;
      (type.value === 'text/html' ? htmls : texts).push(decodeCharset(binary, type.params.charset));
      return;
    }
    const base64 =
      encoding === 'base64'
        ? body.replace(/[^A-Za-z0-9+/=]/g, '')
        : btoa(encoding === 'quoted-printable' ? decodeQuotedPrintable(body) : body);
    result.attachments.push({
      filename: safeFilename(filename || (type.value === 'message/rfc822' ? 'message.eml' : 'attachment.bin')),
      contentType: type.value || 'application/octet-stream',
      size: Math.floor((base64.replace(/=+$/, '').length * 3) / 4),
      content: base64,
    });
  }

  walk(raw, 0);
  result.text = texts.join('\n');
  result.html = htmls.join('<hr>');
  return result;
}

// ─── Addresses ───────────────────────────────────────────────────────────────

/** Split an address header, respecting quotes and angle brackets. */
export function parseAddresses(header: string): EmailAddress[] {
  const result: EmailAddress[] = [];
  let token = '';
  let quote = false;
  let escaped = false;
  let angle = false;
  const add = () => {
    const match = /^(.*)<([^<>\r\n]*)>\s*$/s.exec(token.trim());
    const address = (match ? match[2] : token).trim();
    const name = match?.[1].trim().replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1');
    if (address && !/[\r\n]/.test(address)) result.push(name ? { name, address } : { address });
    token = '';
  };
  for (const ch of header) {
    if (!escaped && ch === '"') quote = !quote;
    if (!quote && ch === '<') angle = true;
    if (!quote && ch === '>') angle = false;
    if ((ch === ',' || ch === ';') && !quote && !angle) add();
    else token += ch;
    escaped = !escaped && quote && ch === '\\';
  }
  add();
  return result;
}

export function isEmailAddress(value: string): boolean {
  return /^[^\s@,;:<>()"\\\u0000-\u001f]+@[^\s@,;:<>()"\\\u0000-\u001f]+$/.test(value);
}

export function formatAddress({ name, address }: EmailAddress): string {
  return name ? `${/[,;<>"@]/.test(name) ? `"${name.replace(/["\\]/g, '\\$&')}"` : name} <${address}>` : address;
}

// ─── Composition ─────────────────────────────────────────────────────────────

export interface OutgoingMessage {
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  subject: string;
  text: string;
  attachments?: EmailAttachment[];
  inReplyTo?: string;
  references?: string[];
  messageId: string;
  date?: Date;
}

function encodeWord(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value) && !value.includes('=?')) return value;
  // Encoded words are limited to 75 characters and must not split a character.
  const words: string[] = [];
  let chunk = '';
  for (const ch of value) {
    if (utf8ToBinary(chunk + ch).length > 42) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${btoa(utf8ToBinary(word))}?=`).join('\r\n ');
}

function encodeAddress({ name, address }: EmailAddress): string {
  if (!isEmailAddress(address)) throw new Error(`Invalid email address: ${address}`);
  if (!name) return address;
  const label = encodeWord(name);
  return `${label === name ? `"${name.replace(/["\\]/g, '\\$&')}"` : label} <${address}>`;
}

export function encodeQuotedPrintable(text: string): string {
  return utf8ToBinary(text.replace(/\r\n?/g, '\n'))
    .split('\n')
    .map((line) => {
      const encoded = line
        // eslint-disable-next-line no-control-regex
        .replace(/[\x00-\x08\x0b-\x1f=\x7f-\xff]/g, (c) => `=${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
        .replace(/[ \t]$/, (c) => (c === ' ' ? '=20' : '=09'));
      return wrapEscaped(encoded).join('=\r\n');
    })
    .join('\r\n');
}

/** Soft breaks must not cut through an =XX escape. */
function wrapEscaped(encoded: string): string[] {
  const out: string[] = [];
  let line = '';
  for (const unit of encoded.match(/=[0-9A-F]{2}|[^=]/g) ?? ['']) {
    if (line.length + unit.length > 75) {
      out.push(line);
      line = '';
    }
    line += unit;
  }
  out.push(line);
  return out;
}

function rfc5322Date(date: Date): string {
  return date.toUTCString().replace(/GMT$/, '+0000');
}

/** Bcc is only written to the sender's own copy, never to the transmitted message. */
export function buildMessage(message: OutgoingMessage, options: { includeBcc?: boolean } = {}): string {
  const singleLine = (value: string) => value.replace(/[\r\n\0]+/g, ' ');
  const list = (addresses: EmailAddress[]) =>
    addresses.map((a) => encodeAddress({ name: a.name && singleLine(a.name), address: a.address })).join(',\r\n ');
  const ids = (message.references ?? []).map(singleLine).filter(Boolean);
  const headers = [
    `Date: ${rfc5322Date(message.date ?? new Date())}`,
    `From: ${encodeAddress(message.from)}`,
    ...(message.to.length ? [`To: ${list(message.to)}`] : []),
    ...(message.cc?.length ? [`Cc: ${list(message.cc)}`] : []),
    ...(options.includeBcc && message.bcc?.length ? [`Bcc: ${list(message.bcc)}`] : []),
    `Subject: ${encodeWord(singleLine(message.subject))}`,
    `Message-ID: ${message.messageId}`,
    ...(message.inReplyTo ? [`In-Reply-To: ${singleLine(message.inReplyTo)}`] : []),
    ...(ids.length ? [`References: ${ids.join('\r\n ')}`] : []),
    'MIME-Version: 1.0',
  ];
  const textPart = [
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    encodeQuotedPrintable(message.text),
  ];
  const attachments = message.attachments ?? [];
  if (!attachments.length) return [...headers, ...textPart, ''].join('\r\n');

  const boundary = `=_mailcow_${message.messageId.replace(/[^a-z0-9]/gi, '').slice(0, 40)}`;
  const parts = attachments.map((attachment) => {
    const name = safeFilename(attachment.filename);
    const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(attachment.contentType) ? attachment.contentType : 'application/octet-stream';
    return [
      `--${boundary}`,
      `Content-Type: ${type}`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${ascii}";\r\n filename*=UTF-8''${encoded}`,
      '',
      (attachment.content ?? '').replace(/(.{76})(?=.)/g, '$1\r\n'),
    ].join('\r\n');
  });
  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    ...textPart,
    ...parts,
    `--${boundary}--`,
    '',
  ].join('\r\n');
}
