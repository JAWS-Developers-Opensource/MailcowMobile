# MailcowMobile

## Stay Connected to Your Email Anywhere

The **Mailcow Client** is an unofficial mobile application designed to provide users with a convenient way to access and manage their Mailcow email accounts on mobile devices. With the Mailcow Client, users can easily view their inbox, read and compose emails, manage folders, and stay connected to their email accounts while on the go. The app offers a user-friendly interface and seamless integration with Mailcow's powerful email server, allowing users to stay productive and organized no matter where they are.

### Built with modern technologies
A mobile email / calendar / tasks / contacts client for [Mailcow](https://mailcow.email) servers, built with **Expo + React Native + Expo Router + TypeScript**.

---

## Join the Alpha

Interested in testing the app? **[Click here to join the alpha program](https://nextcloud.jawsdevelopers.ch/apps/forms/embed/jJmoZQBr92Nidz62po2zmryD)**

---

> ***All credit for the server backend goes to Mailcow. Without a server we couldn't have any client.***
> ***JAWS Developers is neither affiliated nor partnered with Mailcow at this time, and the code is not considered ready for end-user use. There will be no builds until it is safe to use!***

## Features

The app follows the design and behaviour of the desktop [MailcowClient](https://github.com/JAWS-Developers-Opensource/MailcowClient). Everything talks directly to the user's Mailcow server; there is no backend proxy.

| Area | What works |
|------|------------|
| Mail (IMAP) | Folders with unread counts, conversations, server-side search and filters, paging, flags, move, Trash, permanent deletion with confirmation, attachments, message headers |
| Sending (SMTP) | Reply, reply all, forward, Cc/Bcc, attachments (25 MB), signature, drafts and Sent copy on the server |
| Calendar (CalDAV) | Several calendars, recurring events (one occurrence or the whole series), alarms, invitation replies, local reminders |
| Tasks (CalDAV / VTODO) | Create, edit, complete, delete, due date and priority |
| Contacts (CardDAV) | Search, create, edit, delete |
| Phone calendar and contacts | On Android, calendars and contacts appear in the phone's own apps and sync both ways. On iOS, the app opens the profile with which Mailcow sets up the built-in sync |
| App | Several accounts, light and dark theme, English, Italian and German |

> The code still needs a security review and testing on real devices before end users should rely on it.

![Light theme](docs/screenshots/light.png)
![Dark theme](docs/screenshots/dark.png)

### Phone calendar and contacts

Switch them on in **Settings → Phone calendar and contacts**. On Android this replaces DAVx⁵ for the mailbox: remove its account there first, or everything appears twice.

- Android decides when background sync runs: about every 15 minutes, less often to save battery. Opening or leaving the app also syncs.
- If an item was changed both on the phone and on the server, the server's version wins.
- Events older than one year are not copied. Tasks stay in this app, because Android has no shared task storage.
- Guests added in the phone's calendar app and contact photos changed on the phone are not sent to the server. Photos from the server are shown.
- The phone's calendar shows its own reminders. Turn off this app's calendar reminders to avoid getting both.
- On iOS the server's profile also adds the mailbox to Apple Mail.

### Known limits

- Mail needs implicit TLS: IMAP on 993 and SMTP on 465, Mailcow's defaults. STARTTLS (143, 587) is refused because `react-native-tcp-socket` cannot upgrade a live connection reliably.
- For the same reason Sieve filters and vacation replies, which the desktop client manages over port 4190, are not available.
- There is no OAuth sign-in and no notification for new mail. Calendar reminders are planned for the next two weeks whenever the app is opened.

## Quick start (development)

### Prerequisites

- [Node.js](https://nodejs.org/) 22
- [Expo CLI](https://docs.expo.dev/get-started/installation/)
- [Android Studio](https://developer.android.com/studio) and/or Xcode (for native simulators)
- Custom Expo Dev Client or production build (required for native socket modules)

```bash
npm ci
npx expo run:android   # or: npx expo run:ios
npm run start:dev-client
```

> `react-native-tcp-socket` (used for IMAP/SMTP) is a native module and does not run in Expo Go.

## Building for distribution

Maintainers start signed Android and iOS builds from GitHub with the **Expo Build** workflow. The one-time setup and the credentials it needs are in [Expo builds](docs/expo-builds.md).

## Project structure

```
app/                      ← Screens (Expo Router)
components/ui.tsx         ← Shared building blocks of the design system
components/               ← Forms and rows
constants/                ← Design tokens, taken from the desktop client
i18n/                     ← English, Italian and German strings
services/                 ← TLS stream, IMAP, SMTP, DAV and reminders
store/                    ← Zustand state
utils/                    ← MIME, HTML, iCalendar and vCard handling
modules/phone-sync/       ← Android access to the phone's calendars and contacts
patches/                  ← Native fixes applied by patch-package after npm install
```

## Security notes

- Passwords are kept in the OS keystore through `expo-secure-store` and never logged.
- `patches/react-native-tcp-socket+*.patch` makes Android check that the server certificate matches the host name; the library only checks the certificate chain.
- Message HTML is rebuilt from an allowlist of formatting tags without attributes, then shown in a WebView with JavaScript and all resource loading disabled.
- DAV credentials are only sent to the account's own origin, and changes are conditional on the ETag so newer versions are never overwritten.

## Contributing

Contributions are welcome: start with the [contribution guide](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Report security problems [privately](SECURITY.md). Maintainers find more in [CI and test builds](docs/ci.md) and [repository settings](docs/repository-rules.md).

```bash
npm run verify   # lint, types and tests
```

The project has no license yet, so public source code does not mean permission to reuse it.
