import type { Email } from '../types';

const mockService = {
  getEmails: jest.fn(),
  getFolders: jest.fn(async () => []),
  setFlag: jest.fn(async () => undefined),
  deleteEmail: jest.fn(async () => undefined),
};
jest.mock('../services/imap', () => ({
  ImapService: function () {
    return mockService;
  },
  closeMailSession: jest.fn(),
}));

// eslint-disable-next-line import/first
import { useAuthStore } from '../store/authStore';
// eslint-disable-next-line import/first
import { useEmailStore } from '../store/emailStore';

const mail = (uid: number): Email => ({
  id: `INBOX:${uid}`,
  uid,
  folder: 'INBOX',
  subject: `Mail ${uid}`,
  from: { address: 'a@x.test' },
  to: [],
  date: '2026-03-01T09:00:00Z',
  isRead: false,
  isFlagged: false,
  hasAttachments: false,
});
const page = (uids: number[], nextBeforeUid?: number) => ({ emails: uids.map(mail), uidValidity: '1', nextBeforeUid });

describe('emailStore', () => {
  beforeEach(() => {
    useAuthStore.setState({ account: { id: '1' } as never, password: 'p' });
    useEmailStore.getState().reset();
  });

  it('loads pages', async () => {
    mockService.getEmails.mockResolvedValueOnce(page([5, 4], 4)).mockResolvedValueOnce(page([3]));
    await useEmailStore.getState().refresh();
    await useEmailStore.getState().loadMore();
    expect(useEmailStore.getState().emails.map((e) => e.uid)).toEqual([5, 4, 3]);
    expect(useEmailStore.getState().nextBeforeUid).toBeUndefined();
  });

  it('ignores a list that arrives after switching folder', async () => {
    let finish!: (value: unknown) => void;
    mockService.getEmails.mockReturnValueOnce(new Promise((resolve) => (finish = resolve))).mockResolvedValueOnce(page([9]));
    const slow = useEmailStore.getState().refresh();
    await useEmailStore.getState().selectFolder('Sent');
    finish(page([1]));
    await slow;
    expect(useEmailStore.getState().emails.map((e) => e.uid)).toEqual([9]);
  });

  it('shows failures', async () => {
    mockService.getEmails.mockRejectedValueOnce(new Error('offline'));
    await useEmailStore.getState().refresh();
    expect(useEmailStore.getState()).toMatchObject({ error: 'offline', isLoading: false });
  });

  it('changes the list only after the server confirms', async () => {
    mockService.getEmails.mockResolvedValueOnce(page([5]));
    await useEmailStore.getState().refresh();
    mockService.deleteEmail.mockRejectedValueOnce(new Error('denied'));
    await expect(useEmailStore.getState().remove(mail(5), false)).rejects.toThrow('denied');
    expect(useEmailStore.getState().emails).toHaveLength(1);
    await useEmailStore.getState().setFlag(mail(5), 'seen', true);
    expect(useEmailStore.getState().emails[0].isRead).toBe(true);
    await useEmailStore.getState().remove(mail(5), false);
    expect(useEmailStore.getState().emails).toHaveLength(0);
  });
});
