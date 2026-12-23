# Contributing

Thank you for helping improve this unofficial Mailcow app. Reports about usability, tests, translations and documentation are as welcome as code. Follow the [code of conduct](CODE_OF_CONDUCT.md). Use English for issues, commits, pull requests and code comments. Report security problems [privately](SECURITY.md), not in a public issue.

**License decision outstanding:** this repository has no license yet. A public repository is not automatically open source: until the maintainers choose a license, nobody is formally granted the right to reuse the code, and the terms for contributions are not defined. Ask before starting a large contribution, and don't copy third-party code you are not allowed to share.

## Set up a checkout

You need Node.js **22** (see `.nvmrc`) and, to run the app, [Android Studio](https://developer.android.com/studio) with JDK 17, or Xcode on macOS.

```shell
npm ci
npm run android              # or: npm run ios
npm run start:dev-client     # later, when only TypeScript changed
```

Expo Go does not work, because mail needs native sockets. `npm ci` also applies the fixes in `patches/`; don't skip its scripts. You can work on the logic, tests, translations and docs without Android Studio or Xcode.

## Where a change belongs

| Folder | Contents |
| --- | --- |
| `app/`, `components/`, `hooks/` | Screens and interface. Reuse `components/ui.tsx` and the tokens in `constants/`. |
| `i18n/` | Every text in English, Italian and German. |
| `services/` | TLS, IMAP, SMTP, CalDAV, CardDAV and reminders. |
| `store/` | Zustand state. |
| `utils/` | MIME, HTML, iCalendar and vCard handling, without interface code. |
| `patches/` | Fixes to native libraries. Explain any change here in the pull request. |

The design and behavior follow the desktop [MailcowClient](https://github.com/JAWS-Developers-Opensource/MailcowClient). If something should work differently here, say why.

## Checks

Run these before opening a pull request:

```shell
npm run verify        # lint, types, unit tests with coverage thresholds
npm run audit:deps
npm run bundle        # JavaScript for Android and iOS
```

The same checks run on every pull request. Once the essential ones pass, a maintainer approves the full tests, so a check waiting for approval is normal. See [CI](docs/ci.md).

Update Expo, React and React Native together with `npx expo install --fix`, not one by one.

## Security rules a change must keep

- TLS verification is never optional, and credentials only go to the account's own server.
- Passwords stay in `expo-secure-store`. Never put them in logs, app state saved to disk, or errors.
- Mail, invitations, contacts, file names and server responses are hostile input. Message HTML goes through `utils/html.ts` and is shown with JavaScript and resource loading off.
- Changes to calendars, tasks and contacts keep the ETag check and any data the app doesn't understand.

## Pull requests

1. Discuss large changes in an issue first. Work in a fork, on a branch from the current `main`, and keep each pull request to one topic.
2. Add tests for new behavior and errors. Use made-up people, `.test` domains and synthetic messages, never real mail.
3. Fill in the template with what you **actually** tested, on which device and OS version. "Not tested on iOS" is a useful answer.
4. Add screenshots in light and dark theme for interface changes, with fictional data only.
5. A maintainer reviews every pull request. Don't add installers, change the version or push release tags.

Issues labelled [good first issue](https://github.com/JAWS-Developers-Opensource/MailcowMobile/labels/good%20first%20issue) are a good place to start.
