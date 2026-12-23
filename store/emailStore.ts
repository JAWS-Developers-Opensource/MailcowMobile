import { create } from 'zustand';
import { ImapService } from '../services/imap';
import type { Email, EmailFolder, MailSearch } from '../types';
import type { ComposeSeed } from '../utils/mail';
import { currentSession } from './authStore';

interface EmailState {
  folders: EmailFolder[];
  emails: Email[];
  selectedFolder: string;
  search: MailSearch;
  uidValidity?: string;
  nextBeforeUid?: number;
  isLoading: boolean;
  isLoadingMore: boolean;
  error: string | null;
  /** Initial content for the compose screen. */
  seed: ComposeSeed;
  reset: () => void;
  setSeed: (seed: ComposeSeed) => void;
  loadFolders: () => Promise<void>;
  selectFolder: (folder: string) => Promise<void>;
  setSearch: (search: MailSearch) => Promise<void>;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  /** Mutations update the list only after the server confirmed them. */
  setFlag: (email: Email, flag: 'seen' | 'flagged', value: boolean) => Promise<void>;
  markLocally: (id: string, changes: Partial<Email>) => void;
  move: (email: Email, destination: string) => Promise<void>;
  remove: (email: Email, permanent: boolean) => Promise<void>;
}

const initial = {
  folders: [],
  emails: [],
  selectedFolder: 'INBOX',
  search: {},
  uidValidity: undefined,
  nextBeforeUid: undefined,
  isLoading: false,
  isLoadingMore: false,
  error: null,
  seed: {},
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function mailService(): ImapService {
  const { account, password } = currentSession();
  return new ImapService(account, password);
}

/** Identifies the list a request belongs to; results for an older one are dropped. */
let generation = 0;

export const useEmailStore = create<EmailState>((set, get) => ({
  ...initial,
  reset: () => {
    generation++;
    set(initial);
  },
  setSeed: (seed) => set({ seed }),
  loadFolders: async () => {
    const { isCurrent } = currentSession();
    try {
      const folders = await mailService().getFolders();
      if (isCurrent()) set({ folders });
    } catch (error) {
      if (isCurrent()) set({ error: message(error) });
    }
  },
  selectFolder: async (selectedFolder) => {
    set({ selectedFolder, emails: [], search: {}, nextBeforeUid: undefined });
    await get().refresh();
  },
  setSearch: async (search) => {
    set({ search, emails: [], nextBeforeUid: undefined });
    await get().refresh();
  },
  refresh: async () => {
    const request = ++generation;
    set({ isLoading: true, isLoadingMore: false, error: null });
    try {
      const { selectedFolder, search } = get();
      const page = await mailService().getEmails(selectedFolder, { search });
      if (request === generation) set({ ...page, isLoading: false, nextBeforeUid: page.nextBeforeUid });
    } catch (error) {
      if (request === generation) set({ isLoading: false, error: message(error) });
    }
  },
  loadMore: async () => {
    const { nextBeforeUid, isLoading, isLoadingMore, selectedFolder, search, uidValidity } = get();
    if (!nextBeforeUid || isLoading || isLoadingMore) return;
    const request = generation;
    set({ isLoadingMore: true });
    try {
      const page = await mailService().getEmails(selectedFolder, { search, uidValidity, beforeUid: nextBeforeUid });
      if (request !== generation) return;
      set({ emails: [...get().emails, ...page.emails], nextBeforeUid: page.nextBeforeUid, isLoadingMore: false });
    } catch (error) {
      if (request === generation) set({ isLoadingMore: false, error: message(error) });
    }
  },
  setFlag: async (email, flag, value) => {
    const { isCurrent } = currentSession();
    await mailService().setFlag(email, flag, value);
    if (isCurrent()) get().markLocally(email.id, flag === 'seen' ? { isRead: value } : { isFlagged: value });
  },
  markLocally: (id, changes) => {
    const previous = get().emails.find((e) => e.id === id);
    if (!previous) return;
    const unread = changes.isRead === undefined || changes.isRead === previous.isRead ? 0 : changes.isRead ? -1 : 1;
    set({
      emails: get().emails.map((e) => (e.id === id ? { ...e, ...changes } : e)),
      folders: get().folders.map((f) =>
        f.path === previous.folder ? { ...f, unreadCount: Math.max(0, f.unreadCount + unread) } : f,
      ),
    });
  },
  move: async (email, destination) => {
    const { isCurrent } = currentSession();
    await mailService().moveEmail(email, destination);
    if (!isCurrent()) return;
    set({ emails: get().emails.filter((e) => e.id !== email.id) });
    void get().loadFolders();
  },
  remove: async (email, permanent) => {
    const { isCurrent } = currentSession();
    await mailService().deleteEmail(email, permanent);
    if (!isCurrent()) return;
    set({ emails: get().emails.filter((e) => e.id !== email.id) });
    void get().loadFolders();
  },
}));
