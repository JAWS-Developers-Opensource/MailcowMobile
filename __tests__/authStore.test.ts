import type { MailcowAccount } from '../types';

const mockVault = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockVault.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockVault.set(key, value),
  deleteItemAsync: async (key: string) => void mockVault.delete(key),
}));
const mockVerify = jest.fn(async () => undefined);
const mockClose = jest.fn();
jest.mock('../services/imap', () => ({
  ImapService: class {
    verifyCredentials = mockVerify;
  },
  closeMailSession: (id: string) => mockClose(id),
}));

// eslint-disable-next-line import/first
import { useAuthStore } from '../store/authStore';

const account = (id: string, emailAddress: string): MailcowAccount => ({
  id,
  label: emailAddress,
  emailAddress,
  username: emailAddress,
  imapHost: 'mail.example.com',
  imapPort: 993,
  smtpHost: 'mail.example.com',
  smtpPort: 465,
  davBaseUrl: 'https://mail.example.com/SOGo/dav/x',
});
const restart = () => useAuthStore.setState({ accounts: [], account: null, password: null, status: 'idle' });

describe('authStore', () => {
  beforeEach(() => {
    mockVault.clear();
    restart();
  });

  it('stores nothing when verification fails', async () => {
    mockVerify.mockRejectedValueOnce(new Error('Authentication failed'));
    await expect(useAuthStore.getState().signIn(account('1', 'a@x.test'), 'no')).rejects.toThrow();
    expect(mockVault.size).toBe(0);
    expect(useAuthStore.getState().account).toBeNull();
  });

  it('restores several accounts and the active one after a restart', async () => {
    await useAuthStore.getState().signIn(account('1', 'a@x.test'), 'pa');
    await useAuthStore.getState().signIn(account('2', 'b@x.test'), 'pb');
    await useAuthStore.getState().switchAccount('1');
    restart();
    await useAuthStore.getState().restore();
    expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', password: 'pa', account: { id: '1' } });
    expect(useAuthStore.getState().accounts).toHaveLength(2);
  });

  it('updates a mailbox that signs in again', async () => {
    await useAuthStore.getState().signIn(account('1', 'a@x.test'), 'old');
    await useAuthStore.getState().signIn(account('9', 'A@x.test'), 'new');
    expect(useAuthStore.getState().accounts).toHaveLength(1);
    expect(useAuthStore.getState()).toMatchObject({ password: 'new', account: { id: '1' } });
  });

  it('removes credentials on sign-out and falls back to the next account', async () => {
    await useAuthStore.getState().signIn(account('1', 'a@x.test'), 'pa');
    await useAuthStore.getState().signIn(account('2', 'b@x.test'), 'pb');
    await useAuthStore.getState().signOut();
    expect(useAuthStore.getState().account?.id).toBe('1');
    expect([...mockVault.values()]).not.toContain('pb');
    expect(mockClose).toHaveBeenCalledWith('2');
    await useAuthStore.getState().signOut();
    expect(useAuthStore.getState().status).toBe('signed-out');
  });

  it('restores the single account stored by earlier releases', async () => {
    mockVault.set('mc_active', 'old');
    mockVault.set('mc_acct_old', JSON.stringify(account('old', 'a@x.test')));
    mockVault.set('mc_pwd_old', 'p');
    await useAuthStore.getState().restore();
    expect(useAuthStore.getState().account?.id).toBe('old');
  });
});
