/** Minimal SMTP submission client (RFC 5321) over implicit TLS. */

import { TlsStream } from './TlsStream';
import { encodeBase64Utf8 } from '../utils/bytes';

/** `unknown` means the message was handed over but never acknowledged: resending may duplicate it. */
export class SmtpError extends Error {
  constructor(
    message: string,
    readonly delivery: 'failed' | 'unknown' = 'failed',
    readonly code?: number,
  ) {
    super(message);
  }
}

export class SmtpClient {
  private constructor(private readonly stream: TlsStream) {}

  static async connect(host: string, port: number): Promise<SmtpClient> {
    const client = new SmtpClient(await TlsStream.connect(host, port));
    try {
      await client.expect(220);
      await client.command('EHLO [127.0.0.1]', 250);
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  private async expect(expected: number): Promise<string> {
    const lines: string[] = [];
    for (;;) {
      const line = await this.stream.readLine();
      lines.push(line.slice(4));
      if (line[3] === '-') continue;
      const code = Number(line.slice(0, 3));
      // 250 and 251 both accept a recipient.
      if (Math.floor(code / 10) !== Math.floor(expected / 10)) {
        throw new SmtpError(lines.join(' ').trim() || `SMTP error ${code}`, 'failed', code);
      }
      return lines.join('\n');
    }
  }

  private async command(line: string, expected: number): Promise<string> {
    if (/[\r\n]/.test(line)) throw new SmtpError('Invalid SMTP command');
    await this.stream.write(`${line}\r\n`);
    return this.expect(expected);
  }

  async login(username: string, password: string): Promise<void> {
    await this.command(`AUTH PLAIN ${encodeBase64Utf8(`\0${username}\0${password}`)}`, 235);
  }

  /** All recipients must be accepted; otherwise nothing is sent. */
  async send(from: string, recipients: string[], message: string): Promise<void> {
    await this.command(`MAIL FROM:<${from}>`, 250);
    for (const recipient of recipients) {
      try {
        await this.command(`RCPT TO:<${recipient}>`, 250);
      } catch (error) {
        throw error instanceof SmtpError ? new SmtpError(`${recipient}: ${error.message}`, 'failed', error.code) : error;
      }
    }
    await this.command('DATA', 354);
    try {
      await this.stream.write(`${message.replace(/^\./gm, '..').replace(/(?:\r\n)?$/, '\r\n')}.\r\n`);
      await this.expect(250);
    } catch (error) {
      if (error instanceof SmtpError) throw error;
      throw new SmtpError(error instanceof Error ? error.message : String(error), 'unknown');
    }
  }

  close() {
    this.stream.write('QUIT\r\n').catch(() => undefined).finally(() => this.stream.close());
  }
}
