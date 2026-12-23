# Repository settings for owners

These settings can only be changed on GitHub. This page describes what to turn on, not what is already active. On 2026-12-23 `main` had no protection, and Discussions, private vulnerability reporting and the dependency graph were off.

1. **License.** Choose one, add it as `LICENSE`, and update `CONTRIBUTING.md`. Do this before accepting outside contributions.
2. **Security** (Settings → Advanced Security). Turn on private vulnerability reporting, the dependency graph, Dependabot alerts and security updates, secret scanning and push protection.
3. **Actions** (Settings → Actions → General). Read-only default token, no pull request approval by Actions, and approval for all external contributors.
4. **Full tests** (Settings → Environments). Create `full-tests`, enable **Required reviewers**, add the maintainers, and store no secrets in it.
5. **Branch rule** (Settings → Rules → Rulesets) for the default branch, like the desktop repository: no deletion or force push; a pull request with one approval, dismissed after new pushes; code owner review; resolved conversations. Once it has run on `main`, also require `CI - Required - Check` from GitHub Actions.
6. **Discussions** (Settings → General). The issue chooser links to them.
7. **Labels.** The issue forms use `authentication`, `calendar`, `contacts`, `email`, `tasks` and `needs-triage`. GitHub ignores labels that don't exist, so create them.

Recheck `.github/CODEOWNERS` whenever the maintainers change.
