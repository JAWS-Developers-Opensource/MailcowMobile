import type { MailcowAccount } from '../types';
import type { Key } from '../i18n';
import { isEmailAddress } from './mime';

export const normalizeServerHost = (host: string): string =>
  host.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();

export function buildAccount(id: string, email: string, server: string, imapPort: string, smtpPort: string): MailcowAccount | Key {
  const emailAddress = email.trim();
  const host = normalizeServerHost(server);
  const port = (value: string) => (/^\d{1,5}$/.test(value) && Number(value) > 0 && Number(value) < 65536 ? Number(value) : 0);
  if (!isEmailAddress(emailAddress) || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host) || !port(imapPort) || !port(smtpPort)) {
    return 'loginInvalid';
  }
  // These ports only speak STARTTLS, which cannot be used safely (see services/TlsStream.ts).
  if (imapPort === '143' || smtpPort === '587' || smtpPort === '25') return 'loginStarttls';
  return {
    id,
    label: emailAddress,
    emailAddress,
    username: emailAddress,
    imapHost: host,
    imapPort: port(imapPort),
    smtpHost: host,
    smtpPort: port(smtpPort),
    davBaseUrl: `https://${host}/SOGo/dav/${encodeURIComponent(emailAddress)}`,
  };
}

/** Translation key for a sign-in failure. */
export function loginErrorKey(error: unknown): Key {
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  if (message.includes('custom expo dev client')) return 'loginDevClient';
  if (message.includes('authentication failed')) return 'loginMailbox';
  if (message.includes('timed out') || message.includes('timeout')) return 'loginTimeout';
  return 'loginNetwork';
}
