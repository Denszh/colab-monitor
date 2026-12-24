# Changelog

All notable changes to this project will be documented in this file.

## [1.1.0] - 2026-12-24

### Added
- 90-day FIFO expiration countdown card and `planMonthlyCu` / `billingDay` settings (with auto-fallback to earliest observed `colab.log` timestamp when `billingDay` is `0`).
- Live account accelerator eligibility card (`eligibleGpus`, `ineligibleGpus`, `eligibleTpus`) parsed read-only from `~/.config/colab-cli/colab.log`.
- Expiring-soon warning callout when the oldest estimated batch has <= 14 days left.
- Disabled/unlicensed styling for ineligible GPU tiers in the runway table.
- Bilingual `README.md` / `README.zh-CN.md`, `CONTRIBUTING.md`, `SECURITY.md`, `.github/` templates, static hygiene guard (`scripts/check_repo.py`), and GitHub Actions CI.

### Fixed
- Widened the `CU/hr` column in the GPU runway table from `xs` to `sm` so ranges like `6.8–12.8` no longer truncate.

## [1.0.0] - 2026-12-24

### Added
- Initial Orca `trusted-worker` plugin with live status bar item (`Colab <CU>`), 4-card KPI header, active session management (`stop` / two-step `stop --all`), 120-sample local history ledger, GPU/TPU runway comparison, and low-balance desktop notifications.
