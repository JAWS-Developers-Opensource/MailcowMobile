import { buildAccount, loginErrorKey, normalizeServerHost } from '../utils/loginValidation';

describe('sign-in form', () => {
  it('normalizes hosts', () => {
    expect(normalizeServerHost(' https://Mail.Example.com/SOGo/ ')).toBe('mail.example.com');
  });

  it('builds an account', () => {
    expect(buildAccount('1', ' me@example.com ', 'mail.example.com', '993', '465')).toMatchObject({
      username: 'me@example.com',
      imapPort: 993,
      davBaseUrl: 'https://mail.example.com/SOGo/dav/me%40example.com',
    });
  });

  it('rejects invalid input and STARTTLS ports', () => {
    expect(buildAccount('1', 'me', 'mail.example.com', '993', '465')).toBe('loginInvalid');
    expect(buildAccount('1', 'me@example.com', 'user@evil.test', '993', '465')).toBe('loginInvalid');
    expect(buildAccount('1', 'me@example.com', 'mail.example.com', '0', '465')).toBe('loginInvalid');
    expect(buildAccount('1', 'me@example.com', 'mail.example.com', '143', '465')).toBe('loginStarttls');
    expect(buildAccount('1', 'me@example.com', 'mail.example.com', '993', '587')).toBe('loginStarttls');
  });

  it('explains failures', () => {
    expect(loginErrorKey(new Error('Authentication failed'))).toBe('loginMailbox');
    expect(loginErrorKey(new Error('Connection timed out'))).toBe('loginTimeout');
    expect(loginErrorKey(new Error('Certificate does not match host x'))).toBe('loginNetwork');
  });
});
