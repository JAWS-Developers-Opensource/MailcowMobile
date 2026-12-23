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
| App | Several accounts, light and dark theme, English, Italian and German |

> The code still needs a security review and testing on real devices before end users should rely on it.

![Light theme](docs/screenshots/light.png)
![Dark theme](docs/screenshots/dark.png)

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

## Building for distribution (EAS Build)

```bash
# Install EAS CLI
npm install -g eas-cli

# Log in to your Expo account
eas login

# Build preview APK (Android)
eas build --platform android --profile preview

# Build preview IPA (iOS)
eas build --platform ios --profile preview
```

See [Expo Application Services](https://expo.dev/eas) for full documentation.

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
