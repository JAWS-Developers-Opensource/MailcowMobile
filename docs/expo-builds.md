# Expo builds

The **Expo Build** workflow starts signed Android and iOS builds on Expo's servers (EAS). Someone with access to the Expo and Apple accounts sets it up once.

## What you need

| What | For | Where it goes |
| --- | --- | --- |
| Expo account, or better an organization | Both | expo.dev; the free plan has a limited number of builds per month |
| Expo access token | Both | GitHub secret `EXPO_TOKEN` |
| Android signing key | Android | Created and kept by Expo |
| [Apple Developer Program](https://developer.apple.com/programs/) membership, paid yearly | iOS | Apple certificate and profile, created and kept by Expo |

Never put a token, key or password in the repository, an issue or a chat.

## Set up once

Run these in a checkout, after `npm ci`:

```shell
npm install --global eas-cli
eas login
eas init                              # creates the project
eas credentials --platform android    # let Expo create a new keystore
eas credentials --platform ios        # sign in to Apple when asked
```

1. `eas init` adds `extra.eas.projectId`, and possibly `owner`, to `app.json`. Commit that change; it is not secret.
2. Download a backup of the Android keystore from `eas credentials` and store it safely. Apps signed with another key cannot update an installed one.
3. On expo.dev, open **Account settings → Access tokens** and create a token. For an organization, use a robot user with the Developer role.
4. On GitHub, open **Settings → Environments**, create `expo`, add the maintainers as **Required reviewers**, and add the token as the environment secret `EXPO_TOKEN`.

## Build

Run **Actions → Expo Build → Run workflow** and choose:

| Profile | Android | iOS |
| --- | --- | --- |
| `preview` | APK to install directly | Only for iPhones registered with `eas device:create` before the build |
| `production` | AAB for Google Play | IPA for TestFlight and the App Store |

The workflow log links to the build on expo.dev, where the file appears when it is finished. Nothing is sent to a store: do that by hand, after testing. Expo counts the build numbers up by itself; the visible version comes from `package.json`, `app.json` and `android/app/build.gradle`.

A `preview` APK cannot replace one from the **Android Build** workflow or a development build, because the signatures differ. Uninstall the old one first.
