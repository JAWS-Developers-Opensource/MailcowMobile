# CI and test builds

`ci.yml` runs for every pull request, forks included, and for every push to `main`. Contributor code gets a read-only token and no secrets.

**1. Essential checks** start by themselves:

| Check | What it covers |
| --- | --- |
| Code - Quality - Check | ESLint, TypeScript, and Jest with the coverage thresholds in `package.json`. |
| Code - Security - Check | gitleaks over the whole Git history, actionlint and zizmor. |
| Dependencies - Security - Check | No critical advisory in any package, and valid registry signatures. |
| Code - Security - TypeScript / Workflows | CodeQL, in `codeql.yml`. It also runs weekly and doesn't hold back the full tests. |

**2. Full Tests - Maintainer - Approval** waits for a maintainer on pull requests: open the run, then **Review deployments → full-tests → Approve and deploy** (nothing is deployed). Each new push needs a new approval. Without reviewers on the `full-tests` environment, the full tests start unapproved; see [repository settings](repository-rules.md).

**3. Full tests:**

| Check | What it covers |
| --- | --- |
| App - Bundle - Android and iOS | The JavaScript bundles for both systems. |
| App - Android - Build | The native Android app compiles, including the patched socket library. |
| App - Android - Phone Sync | On an Android emulator, the phone's real calendar and contacts storage accepts what the sync writes, and reports edits and deletions back. |

**CI - Required - Check** passes only if every job above in `ci.yml` succeeded. It is the one check to require in the branch rules.

## What CI does not cover

- The native iOS app is not compiled, and no check runs the whole app on a device or against a real Mailcow server.
- `__tests__/phoneSync.test.ts` uses a simulated phone and server. It records the operations that the emulator test replays; after changing them, run it with `UPDATE_FIXTURES=1`.
- Expo 55 brings packages with high-severity advisories that only a major Expo upgrade removes. The dependency check therefore stops at critical ones. Review `npm audit` when upgrading Expo, then lower the threshold.
- GitHub's dependency review is not used, because the repository's dependency graph was off on 2026-12-23.

## Signed builds

**Expo Build** makes signed Android and iOS builds on Expo's servers. See [Expo builds](expo-builds.md).

## Test APK

Run **Actions → Android Build → Run workflow**. The run offers an APK with its SHA256 checksum for one day. It is signed with the public debug key in this repository: use it for testing only, never publish it.

## Releases

Pushing a `v*` tag, or running **Actions → Release** by hand, publishes a GitHub Release. Both builds use the `expo` environment, so with required reviewers the release waits until they are approved or rejected. A failed or rejected build does not stop it. The release text says what was built and links the two previous version tags.

The builds run on Expo's servers and the workflow does not download the files yet, so none is attached.

`__tests__/repository.test.ts` enforces these limits: no publishing outside **Release**, no secrets outside **Expo Build** and **Release**, actions pinned to full commits, and full tests only after approval.
