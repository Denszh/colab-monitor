# Changelog

All notable changes to this project will be documented in this file.

## [2.1.1] - 2026-12-25

### Fixed
- Fixed `.cm-btn--primary` ("Fallback Launch" / "梯队一键开卡" and "Keep Running") contrast in Orca's dark theme by using explicit `--cm-cta-bg` / `--cm-cta-fg` tokens instead of inheriting Orca's light `--orca-primary` foreground color.

## [2.1.0] - 2026-12-25

### Added
- **Smart GPU Fallback Launch**: one-click ladder launch across `G4 → A100 (80GB) → A100 (40GB) → L4 → T4` (or custom presets/toggles), automatically cascading on capacity (`502/503/504`) and skipping ineligible tiers (`400`).
- **Polite GPU Waitlist + Auto-Release**: bounded, rate-limit-friendly waitlist (`>=120s` interval, max 20 attempts) with desktop alerts on allocation and automatic stop of unclaimed `IDLE` runtimes (`waitlistAutoReleaseMin`).
- **One-Click Handoff**: active runtime cards now include **Open Notebook** (direct `colab url` attachment), **SSH** (`colab ssh -s <name>`), and **Agent** prompt copy buttons.
- **24-Hour Availability Heatmap**: local hourly GPU allocation success rate visualization in the Trend tab.
- **Idle Burn Alerts**: desktop notification when an active runtime remains `IDLE` continuously past `idleAlertMinutes`.

## [2.0.0] - 2026-12-25

### Changed
- Redesigned the sidebar panel from `ui: "components"` to a zero-dependency native HTML/CSS/SVG UI (`panel/index.html`) matching Orca's `--orca-*` light/dark theme tokens.
- Added 4-tier semantic health colors (`ok`, `busy`, `strained`, `critical`), rising 4-bar signal pips, breathing burn indicators, gliding segmented tab pill, `requestAnimationFrame` count-up numbers, and full `prefers-reduced-motion` support.
- Added interactive multi-stop gradient SVG sparklines & full balance history chart with hover crosshair tooltips and Y-axis ticks.
- Replaced static GPU table with an interactive color-coded GPU/TPU runway matrix featuring expandable spec drawers and one-click `colab new` CLI copy buttons with toast feedback.
- Upgraded status bar click action to `colab.show` (`Show Colab Monitor`), opening the panel directly and triggering a background refresh.
- Added `language` setting (`auto` / `en` / `zh-CN`) for full English and 简体中文 localization across the panel, status bar, and notifications.
- Added Orca Marketplace visual assets (`media/icon.png`, `media/cover.png`, `media/screenshot-dark.png`, `media/screenshot-light.png`, `media/screenshot-trends.png`) generated via `tools/shoot-media.mjs`.

## [1.1.0] - 2026-12-24

### Added
- 90-day FIFO expiration countdown card and `planMonthlyCu` / `billingDay` settings.
- Live account accelerator eligibility card (`eligibleGpus`, `ineligibleGpus`, `eligibleTpus`) parsed read-only from `~/.config/colab-cli/colab.log`.
- Expiring-soon warning callout when the oldest estimated batch has <= 14 days left.

## [1.0.0] - 2026-12-24

### Added
- Initial Orca `trusted-worker` plugin with live status bar item (`Colab <CU>`), 4-card KPI header, active session management, 120-sample local history ledger, and low-balance desktop notifications.
