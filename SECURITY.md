# Security policy

## Reporting a vulnerability

Please don't report security problems in public issues, pull requests or discussions. Report them privately instead:

- **Preferred:** [report a vulnerability](https://github.com/supertext/WebStackAtlas-Supertext-Translation/security/advisories/new) through GitHub's private vulnerability reporting.
- **Or by email:** support@supertext.com, with "Security" in the subject.

Please include what you found, the steps to reproduce it, the affected version and the impact you see. We'll confirm that we received it, keep you posted while we work on a fix and credit you in the release notes if you like.

## Supported versions

Security fixes go into the latest release and `main`. Please check that the problem still exists there before reporting.

The service holds one secret, `SESSION_SECRET` (it signs the sign-in cookies). If you think it leaked, tell Remy at once: a new value in Railway's variables signs everyone out (see [docs/INSTALLATION.md → Settings](docs/INSTALLATION.md#settings)). The scan's results are company-level data from public websites and registers; it stores no personal data from uploads (columns naming a person are dropped).
