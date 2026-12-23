import { create } from 'zustand';
import { closeMailSession, ImapService } from '../services/imap';
import type { AuthStatus, MailcowAccount } from '../types';
import {
  deleteAccount,
  loadAccounts,
  saveAccount,
  saveActiveAccountId,
  type StoredAccount,
} from '../utils/secureStorage';

interface AuthState {
  accounts: StoredAccount[];
  account: MailcowAccount | null;
  password: string | null;
  /** `idle` until the stored session has been read. */
  status: AuthStatus;
  restore: () => Promise<void>;
  /** Verify the mailbox, then store and activate the account. */
  signIn: (account: MailcowAccount, password: string) => Promise<void>;
  switchAccount: (id: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const activate = (entry?: StoredAccount) => ({
  account: entry?.account ?? null,
  password: entry?.password ?? null,
  status: (entry ? 'authenticated' : 'signed-out') as AuthStatus,
});

export const useAuthStore = create<AuthState>((set, get) => ({
  accounts: [],
  account: null,
  password: null,
  status: 'idle',
  restore: async () => {
    try {
      const { accounts, activeId } = await loadAccounts();
      set({ accounts, ...activate(accounts.find((a) => a.account.id === activeId) ?? accounts[0]) });
    } catch {
      set({ accounts: [], ...activate() });
    }
  },
  signIn: async (account, password) => {
    await new ImapService(account, password).verifyCredentials();
    // Signing in again to a known mailbox updates it instead of adding a duplicate.
    const known = get().accounts.find(
      (a) => a.account.emailAddress.toLowerCase() === account.emailAddress.toLowerCase() && a.account.imapHost === account.imapHost,
    );
    const entry = { account: { ...account, id: known?.account.id ?? account.id }, password };
    if (known) closeMailSession(known.account.id);
    await saveAccount(entry);
    await saveActiveAccountId(entry.account.id);
    set({
      accounts: known ? get().accounts.map((a) => (a === known ? entry : a)) : [...get().accounts, entry],
      ...activate(entry),
    });
  },
  switchAccount: async (id) => {
    const entry = get().accounts.find((a) => a.account.id === id);
    if (!entry) return;
    await saveActiveAccountId(id);
    set(activate(entry));
  },
  signOut: async () => {
    const id = get().account?.id;
    if (!id) return;
    closeMailSession(id);
    const accounts = get().accounts.filter((a) => a.account.id !== id);
    await deleteAccount(id);
    await saveActiveAccountId(accounts[0]?.account.id ?? null);
    set({ accounts, ...activate(accounts[0]) });
  },
}));

/** Credentials of the active account, plus a check that it is still active when a request returns. */
export function currentSession() {
  const { account, password } = useAuthStore.getState();
  if (!account || !password) throw new Error('Not signed in');
  return { account, password, isCurrent: () => useAuthStore.getState().account?.id === account.id };
}
