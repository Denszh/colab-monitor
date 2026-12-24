# Security Policy

## Scope & Privacy

Colab Monitor runs completely locally inside Orca:

- Executes the local `colab` CLI binary via Node's `execFile` (never via a shell).
- Reads `~/.config/colab-cli/colab.log` read-only solely to extract non-sensitive accelerator eligibility flags and the earliest positive-balance timestamp.
- Never reads, stores, or transmits Google OAuth tokens, cookies, or account credentials.
- Stores balance snapshots and up to 120 history samples only in Orca's plugin-scoped storage (`storage:own`).

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories on this repository instead of opening a public issue.
