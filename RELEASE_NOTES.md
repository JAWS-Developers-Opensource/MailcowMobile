# Release Notes

## 0.1.0

### What's new
- New interface based on the desktop MailcowClient: colours, Instrument Sans, avatars, icons, light and dark theme
- English, Italian and German
- Several accounts, restored when the app starts
- Mail: conversations, search, filters, paging, move, attachments, message headers, server drafts, signature, Sent copy
- Calendar: several calendars, recurring events, invitation replies, local reminders
- Android: calendars and contacts appear in the phone's own apps and sync both ways, so DAVx⁵ is no longer needed for them
- iOS: opens Mailcow's profile for the built-in calendar and contacts sync
- Tasks and contacts can be edited and deleted without losing data added by other clients

### Fixed
- The IMAP client no longer writes the password to the log
- Message bodies are loaded, with correct handling of attachments and character sets
- "Move to Trash" moves the message instead of deleting it for good
- Calendars, tasks and contacts load from SOGo (the request URLs were wrong)
- Android checks that the certificate matches the server name
- `npm ci` works again

### Changed
- Ports 143 and 587 (STARTTLS) are refused; use 993 and 465
- Pushing a `v*` tag no longer builds or publishes a release; maintainers start test builds by hand
- Existing development builds must be rebuilt, because native modules were added

## 0.0.1 (Initial scaffold)

### What's new
- Initial project scaffold with Expo Router + React Native + TypeScript
- Login screen with server configuration
- Email inbox (IMAP, mock) with folder navigation
- Email detail view with reply, forward, and delete actions
- Compose new email with To / Cc / Bcc / Subject / Body
- Calendar view with monthly grid and event creation
- Tasks view with filter (active / all / completed) and task creation
- Contacts view with search and contact creation
- Settings screen with account info, toggles, and sign out
- CalDAV service interface (calendar events + tasks / VTODO)
- CardDAV service interface (contacts)
- IMAP / SMTP service interface
- Zustand stores for auth, email, calendar, tasks, and contacts
- Light + dark theme support
- GitHub issue templates (bug, feature, auth, email, calendar, contacts, tasks)
- EAS Build configuration for Android (APK) and iOS (IPA)
