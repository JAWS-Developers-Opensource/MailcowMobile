import * as Crypto from 'expo-crypto';
import type { ComposeEmailPayload, Email, MailcowAccount } from '../types';
import { buildMessage, isEmailAddress, type OutgoingMessage } from '../utils/mime';
import { ImapService } from './imap';
import { SmtpClient } from './SmtpClient';

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

function outgoing(account: MailcowAccount, payload: ComposeEmailPayload): OutgoingMessage {
  return {
    from: { address: account.emailAddress },
    to: payload.to,
    cc: payload.cc,
    bcc: payload.bcc,
    subject: payload.subject,
    text: payload.bodyText,
    attachments: payload.attachments,
    inReplyTo: payload.inReplyTo,
    references: payload.references,
    messageId: `<${Crypto.randomUUID()}@${account.emailAddress.split('@')[1]}>`,
  };
}

/** Send through the account's server. Resolves with the outcome of the Sent copy. */
export async function sendEmail(
  account: MailcowAccount,
  password: string,
  payload: ComposeEmailPayload,
): Promise<{ sentCopy: boolean }> {
  const recipients = [...payload.to, ...(payload.cc ?? []), ...(payload.bcc ?? [])].map((a) => a.address);
  const invalid = recipients.find((address) => !isEmailAddress(address));
  if (invalid) throw new Error(`Invalid email address: ${invalid}`);
  if (!recipients.length) throw new Error('At least one recipient is required');

  const message = outgoing(account, payload);
  const source = buildMessage(message);
  const client = await SmtpClient.connect(account.smtpHost, account.smtpPort);
  try {
    await client.login(account.username, password);
    await client.send(account.emailAddress, [...new Set(recipients)], source);
  } finally {
    client.close();
  }
  try {
    await new ImapService(account, password).saveSentCopy(buildMessage(message, { includeBcc: true }));
    return { sentCopy: true };
  } catch {
    return { sentCopy: false };
  }
}

export async function saveDraft(
  account: MailcowAccount,
  password: string,
  payload: ComposeEmailPayload,
  previous?: Email,
): Promise<void> {
  // Half-typed addresses would make the draft impossible to compose.
  const valid = (list?: ComposeEmailPayload['to']) => (list ?? []).filter((a) => isEmailAddress(a.address));
  const draft = { ...payload, to: valid(payload.to), cc: valid(payload.cc), bcc: valid(payload.bcc) };
  await new ImapService(account, password).saveDraft(
    buildMessage(outgoing(account, draft), { includeBcc: true }),
    previous,
  );
}
