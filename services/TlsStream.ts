/**
 * TLS byte stream shared by the IMAP and SMTP clients.
 *
 * Only implicit TLS is offered. react-native-tcp-socket cannot upgrade a live
 * plaintext connection reliably (its Android reader keeps the raw stream), so
 * STARTTLS is not an option and credentials are never sent in the clear.
 */

import TcpSocket from 'react-native-tcp-socket';

export const TCP_UNAVAILABLE =
  'Mail requires a custom Expo dev client or production build. Run: npx expo run:android (or run:ios)';

const MAX_LINE = 1024 * 1024;

type Socket = ReturnType<typeof TcpSocket.connectTLS>;

export class TlsStream {
  private chunks: string[] = [];
  private available = 0;
  private failure: Error | null = null;
  private wake: (() => void) | null = null;

  private constructor(
    private readonly socket: Socket,
    private readonly timeoutMs: number,
  ) {
    socket.on('data', (data: unknown) => {
      const chunk = typeof data === 'string' ? data : (data as Buffer).toString('latin1');
      this.chunks.push(chunk);
      this.available += chunk.length;
      this.wake?.();
    });
    socket.on('error', (error: unknown) => this.fail(error instanceof Error ? error : new Error(String(error))));
    socket.on('close', () => this.fail(new Error('The server closed the connection')));
  }

  static connect(host: string, port: number, timeoutMs = 30_000): Promise<TlsStream> {
    return new Promise((resolve, reject) => {
      let socket: Socket;
      try {
        socket = TcpSocket.connectTLS({ host, port, connectTimeout: timeoutMs });
      } catch {
        reject(new Error(TCP_UNAVAILABLE));
        return;
      }
      const stream = new TlsStream(socket, timeoutMs);
      const timer = setTimeout(() => stream.fail(new Error('Connection timed out')), timeoutMs);
      stream.wake = () => {
        if (stream.failure) {
          clearTimeout(timer);
          socket.destroy();
          reject(stream.failure);
        }
      };
      socket.on('connect', () => {
        clearTimeout(timer);
        stream.wake = null;
        if (stream.failure) reject(stream.failure);
        else resolve(stream);
      });
    });
  }

  get usable(): boolean {
    return !this.failure;
  }

  private fail(error: Error) {
    this.failure ??= error;
    this.wake?.();
  }

  /** The timeout measures silence, so large downloads on slow links still complete. */
  private more(): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        this.wake = null;
        if (this.failure) reject(this.failure);
        else resolve();
      };
      const timer = setTimeout(() => {
        this.failure ??= new Error('The server timed out');
        this.socket.destroy();
        done();
      }, this.timeoutMs);
      this.wake = done;
    });
  }

  private take(length: number, skip = 0): string {
    const all = this.chunks.length === 1 ? this.chunks[0] : this.chunks.join('');
    const rest = all.slice(length + skip);
    this.chunks = rest ? [rest] : [];
    this.available = rest.length;
    return all.slice(0, length);
  }

  async readLine(): Promise<string> {
    for (;;) {
      if (this.chunks.length > 1) this.chunks = [this.chunks.join('')];
      const end = this.chunks[0]?.indexOf('\r\n') ?? -1;
      if (end >= 0) return this.take(end, 2);
      if (this.available > MAX_LINE) throw new Error('The server sent an oversized response');
      await this.more();
    }
  }

  async readBytes(length: number): Promise<string> {
    while (this.available < length) await this.more();
    return this.take(length);
  }

  /** `data` is a binary string. */
  write(data: string): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      try {
        this.socket.write(data, 'latin1', (error?: Error | null) => (error ? reject(error) : resolve()));
      } catch (error) {
        reject(error);
      }
    });
  }

  close() {
    this.fail(new Error('Connection closed'));
    this.socket.destroy();
  }
}
