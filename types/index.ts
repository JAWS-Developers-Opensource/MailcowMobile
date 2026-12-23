// ─── Account / Auth ──────────────────────────────────────────────────────────

export interface MailcowAccount {
  id: string;
  label: string;
  emailAddress: string;
  /** IMAP hostname, e.g. mail.example.com. Implicit TLS only. */
  imapHost: string;
  imapPort: number;
  /** SMTP hostname. Implicit TLS only. */
  smtpHost: string;
  smtpPort: number;
  /** CalDAV / CardDAV base URL */
  davBaseUrl: string;
  username: string;
}

export type AuthStatus = 'idle' | 'authenticated' | 'signed-out';

// ─── Email ────────────────────────────────────────────────────────────────────

export interface EmailAddress {
  name?: string;
  address: string;
}

export interface EmailAttachment {
  filename: string;
  contentType: string;
  size: number;
  /** base64 */
  content?: string;
}

/** Message summary as shown in lists. */
export interface Email {
  id: string;
  uid: number;
  folder: string;
  uidValidity?: string;
  subject: string;
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  replyTo?: EmailAddress[];
  date: string; // ISO 8601
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
  bodyText?: string;
  /** Untrusted: only render through utils/html. */
  bodyHtml?: string;
  rawHeaders?: string;
  isRead: boolean;
  isFlagged: boolean;
  hasAttachments: boolean;
  attachments?: EmailAttachment[];
}

export type FolderRole = 'inbox' | 'sent' | 'drafts' | 'trash' | 'archive' | 'junk';

export interface EmailFolder {
  name: string;
  path: string;
  delimiter: string;
  role?: FolderRole;
  unreadCount: number;
  totalCount: number;
}

export interface MailSearch {
  text?: string;
  from?: string;
  subject?: string;
  unread?: boolean;
  flagged?: boolean;
}

export interface EmailPage {
  emails: Email[];
  uidValidity: string;
  /** Continue below this UID; undefined when the folder is exhausted. */
  nextBeforeUid?: number;
}

export interface ComposeEmailPayload {
  to: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  subject: string;
  bodyText: string;
  attachments?: EmailAttachment[];
  inReplyTo?: string;
  references?: string[];
}

// ─── DAV ──────────────────────────────────────────────────────────────────────

export interface DavCollection {
  url: string;
  name: string;
  color?: string;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  components: string[];
}

export interface DavResource {
  url: string;
  collectionUrl: string;
  etag: string;
  data: string;
}

// ─── Calendar ─────────────────────────────────────────────────────────────────

export interface Occurrence {
  uid: string;
  /** Empty for a non-recurring event. */
  recurrenceId: string;
  title: string;
  description: string;
  location: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  organizer: string;
  participation: string;
  alarms: { id: string; triggerMs: number }[];
}

export interface CalendarEvent extends Occurrence {
  id: string;
  color: string;
  resource: DavResource;
}

export type Participation = 'ACCEPTED' | 'TENTATIVE' | 'DECLINED';

export interface EventDraft {
  title: string;
  description?: string;
  location?: string;
  /** ISO 8601 instant, or YYYY-MM-DD for all-day events. */
  start: string;
  /** Exclusive for all-day events, as in iCalendar. */
  end: string;
  allDay: boolean;
  recurrence?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  alarmMinutes?: number;
  zone?: string;
}

// ─── Tasks ────────────────────────────────────────────────────────────────────

export type TaskPriority = 'none' | 'low' | 'medium' | 'high';
export type TaskStatus = 'needs-action' | 'in-process' | 'completed' | 'cancelled';

export interface TaskFields {
  title: string;
  description?: string;
  dueDate?: string; // YYYY-MM-DD
  priority: TaskPriority;
  status: TaskStatus;
}

export interface Task extends TaskFields {
  id: string;
  resource: DavResource;
}

// ─── Contacts ─────────────────────────────────────────────────────────────────

export interface ContactFields {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  title: string;
  birthday: string;
  address: string;
  city: string;
  country: string;
  website: string;
  notes: string;
}

export interface Contact extends ContactFields {
  id: string;
  displayName: string;
  emails: string[];
  phones: string[];
  resource: DavResource;
}
