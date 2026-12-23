/** IMAP4rev1 client (RFC 3501) with MOVE, UIDPLUS, SPECIAL-USE and LIST-STATUS support. */

import { TlsStream } from './TlsStream';
import { encodeBase64Utf8 } from '../utils/bytes';

const MAX_LITERAL = 40 * 1024 * 1024;

export type ImapValue = string | null | ImapValue[];
/** Binary content sent as an IMAP literal. */
export interface Literal {
  literal: string;
}
type Argument = string | Literal;

export class ImapError extends Error {
  constructor(
    message: string,
    readonly code: 'auth' | 'no' = 'no',
  ) {
    super(message);
  }
}

interface Response {
  /** Text of the line with literals replaced by their size marker. */
  line: string;
  parts: Argument[];
}

/** Parse a response into atoms, strings and nested lists. */
export function parseValues(parts: Argument[]): ImapValue[] {
  const root: ImapValue[] = [];
  const stack: ImapValue[][] = [root];
  for (const part of parts) {
    const top = () => stack[stack.length - 1];
    if (typeof part !== 'string') {
      top().push(part.literal);
      continue;
    }
    let i = 0;
    while (i < part.length) {
      const ch = part[i];
      if (ch === ' ') {
        i++;
      } else if (ch === '(') {
        const list: ImapValue[] = [];
        top().push(list);
        stack.push(list);
        i++;
      } else if (ch === ')') {
        if (stack.length > 1) stack.pop();
        i++;
      } else if (ch === '"') {
        let value = '';
        for (i++; i < part.length && part[i] !== '"'; i++) {
          if (part[i] === '\\') i++;
          value += part[i] ?? '';
        }
        i++;
        top().push(value);
      } else {
        const start = i;
        let bracket = 0;
        for (; i < part.length; i++) {
          if (part[i] === '[') bracket++;
          else if (part[i] === ']') bracket--;
          else if (bracket <= 0 && (part[i] === ' ' || part[i] === '(' || part[i] === ')')) break;
        }
        const atom = part.slice(start, i);
        top().push(atom.toUpperCase() === 'NIL' ? null : atom);
      }
    }
  }
  return root;
}

/** Turn [name, value, name, value…] into a lookup with upper-case names. */
export function pairs(list: ImapValue): Map<string, ImapValue> {
  const map = new Map<string, ImapValue>();
  if (Array.isArray(list)) {
    for (let i = 0; i + 1 < list.length; i += 2) map.set(String(list[i]).toUpperCase(), list[i + 1]);
  }
  return map;
}

/** Mailbox names use modified UTF-7 (RFC 3501 §5.1.3). */
export function decodeMailbox(name: string): string {
  return name.replace(/&([^-]*)-/g, (_, encoded: string) => {
    if (!encoded) return '&';
    const bytes = atob(encoded.replace(/,/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4));
    let out = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1));
    }
    return out;
  });
}

export function encodeMailbox(name: string): string {
  return name.replace(/&/g, '&-').replace(/[^\x20-\x7e]+/g, (run) => {
    let bytes = '';
    for (let i = 0; i < run.length; i++) {
      const code = run.charCodeAt(i);
      bytes += String.fromCharCode(code >> 8, code & 0xff);
    }
    return `&${btoa(bytes).replace(/=+$/, '').replace(/\//g, ',')}-`;
  });
}

export function quote(value: string): Argument {
  return /^[\x20-\x7e]*$/.test(value) ? `"${value.replace(/["\\]/g, '\\$&')}"` : { literal: value };
}

export class ImapClient {
  private tag = 0;
  private capabilities = new Set<string>();
  selected: { path: string; exists: number; uidNext: number; uidValidity: string } | null = null;

  private constructor(private readonly stream: TlsStream) {}

  static async connect(host: string, port: number): Promise<ImapClient> {
    const client = new ImapClient(await TlsStream.connect(host, port));
    try {
      const { line } = await client.read();
      if (!/^\* OK\b/i.test(line)) throw new Error('The IMAP server refused the connection');
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  get usable(): boolean {
    return this.stream.usable;
  }

  has(capability: string): boolean {
    return this.capabilities.has(capability);
  }

  close() {
    this.stream.close();
  }

  private async read(): Promise<Response> {
    const parts: Argument[] = [];
    let line = '';
    for (;;) {
      const text = await this.stream.readLine();
      const marker = /\{(\d+)\}$/.exec(text);
      line += text;
      if (!marker) {
        parts.push(text);
        return { line, parts };
      }
      const size = Number(marker[1]);
      if (size > MAX_LITERAL) {
        this.close();
        throw new Error('Message exceeds the 40 MB viewing limit');
      }
      parts.push(text.slice(0, marker.index), { literal: await this.stream.readBytes(size) });
    }
  }

  /** One command at a time; callers serialise access. Returns the untagged responses. */
  async command(...args: Argument[]): Promise<{ untagged: Response[]; status: string }> {
    const tag = `M${++this.tag}`;
    const untagged: Response[] = [];
    const finish = (response: Response) => {
      const status = response.line.slice(tag.length + 1);
      if (/^OK\b/i.test(status)) return { untagged, status };
      throw new ImapError(status.replace(/^(NO|BAD)\s+(\[[^\]]*\]\s*)?/i, '') || 'The server rejected the request');
    };
    let pending = tag;
    for (const arg of args) {
      if (typeof arg === 'string') {
        pending += ` ${arg}`;
        continue;
      }
      await this.stream.write(`${pending} {${arg.literal.length}}\r\n`);
      for (;;) {
        const response = await this.read();
        if (response.line.startsWith('+')) break;
        if (response.line.startsWith(`${tag} `)) return finish(response);
        untagged.push(response);
      }
      await this.stream.write(arg.literal);
      pending = '';
    }
    await this.stream.write(`${pending}\r\n`);
    for (;;) {
      const response = await this.read();
      if (response.line.startsWith(`${tag} `)) return finish(response);
      untagged.push(response);
    }
  }

  async login(username: string, password: string): Promise<void> {
    const tag = `M${++this.tag}`;
    await this.stream.write(`${tag} AUTHENTICATE PLAIN\r\n`);
    for (;;) {
      const { line } = await this.read();
      if (line.startsWith('+')) await this.stream.write(`${encodeBase64Utf8(`\0${username}\0${password}`)}\r\n`);
      else if (line.startsWith(`${tag} `)) {
        if (!/^OK\b/i.test(line.slice(tag.length + 1))) throw new ImapError('Authentication failed', 'auth');
        break;
      } else if (/^\* BYE\b/i.test(line)) throw new Error('The IMAP server closed the connection');
    }
    const { untagged } = await this.command('CAPABILITY');
    for (const { line } of untagged) {
      if (/^\* CAPABILITY /i.test(line)) this.capabilities = new Set(line.slice(13).toUpperCase().split(' '));
    }
  }

  async select(path: string): Promise<NonNullable<ImapClient['selected']>> {
    this.selected = null;
    const { untagged } = await this.command('SELECT', quote(encodeMailbox(path)));
    const text = untagged.map((r) => r.line).join('\n');
    const number = (pattern: RegExp) => pattern.exec(text)?.[1] ?? '0';
    this.selected = {
      path,
      exists: Number(number(/^\* (\d+) EXISTS/im)),
      uidNext: Number(number(/\[UIDNEXT (\d+)\]/i)),
      uidValidity: number(/\[UIDVALIDITY (\d+)\]/i),
    };
    return this.selected;
  }

  /** `criteria` alternates keywords and quoted/literal strings. */
  async search(...criteria: Argument[]): Promise<number[]> {
    const charset = criteria.some((c) => typeof c !== 'string') ? ['CHARSET UTF-8'] : [];
    const { untagged } = await this.command('UID SEARCH', ...charset, ...criteria);
    return untagged
      .filter((r) => /^\* SEARCH\b/i.test(r.line))
      .flatMap((r) => r.line.slice(8).trim().split(/\s+/).filter(Boolean).map(Number));
  }

  async fetch(uids: number[], items: string): Promise<Map<string, ImapValue>[]> {
    if (!uids.length) return [];
    const { untagged } = await this.command('UID FETCH', uids.join(','), items);
    return untagged
      .filter((r) => /^\* \d+ FETCH /i.test(r.line))
      .map((r) => pairs(parseValues(r.parts)[3] ?? []))
      .filter((map) => map.has('UID'));
  }

  async store(uids: number[], flag: string, value: boolean): Promise<void> {
    await this.command('UID STORE', uids.join(','), `${value ? '+' : '-'}FLAGS.SILENT`, `(${flag})`);
  }

  async move(uids: number[], destination: string): Promise<void> {
    const target = quote(encodeMailbox(destination));
    if (this.has('MOVE')) {
      await this.command('UID MOVE', uids.join(','), target);
      return;
    }
    // Without UIDPLUS, EXPUNGE would also remove messages other clients marked as deleted.
    if (!this.has('UIDPLUS')) throw new Error('The server cannot safely move selected messages');
    await this.command('UID COPY', uids.join(','), target);
    await this.expunge(uids);
  }

  async expunge(uids: number[]): Promise<void> {
    if (!this.has('UIDPLUS')) throw new Error('The server cannot safely delete selected messages');
    await this.store(uids, '\\Deleted', true);
    await this.command('UID EXPUNGE', uids.join(','));
  }

  /** Returns the new UID when the server reports it. */
  async append(path: string, message: string, flag: string): Promise<number | undefined> {
    const { status } = await this.command('APPEND', quote(encodeMailbox(path)), `(${flag})`, { literal: message });
    const uid = /\[APPENDUID \d+ (\d+)\]/i.exec(status)?.[1];
    return uid ? Number(uid) : undefined;
  }
}
