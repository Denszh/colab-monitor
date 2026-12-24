<div align="center">

# Colab Monitor

**A native Google Colab compute-unit & GPU/TPU monitor plugin for Orca**

<p>
  <a href="https://github.com/Denszh/colab-monitor/releases/latest"><img src="https://img.shields.io/badge/Version-v1.1.0-0F3A8A?style=for-the-badge&logo=github&logoColor=white" alt="Version v1.1.0" /></a>
  <a href="https://github.com/Denszh/colab-monitor/actions/workflows/ci.yml"><img src="https://github.com/Denszh/colab-monitor/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3DA639?style=for-the-badge" alt="License MIT" /></a>
  <img src="https://img.shields.io/badge/Orca-%3E%3D1.4.248-0D9488?style=for-the-badge" alt="Orca >= 1.4.248" />
  <img src="https://img.shields.io/badge/Deps-Zero-4E4D49?style=for-the-badge" alt="Zero Dependencies" />
</p>

<p>
  <b>English</b> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

</div>

**Colab Monitor** brings live Google Colab resource visibility directly into [Orca](https://github.com/stablyai/orca) — zero external npm dependencies, no browser scraping, no extra tokens, powered purely by your local [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli).

<p align="center">
  <img src="docs/preview.png" alt="Colab Monitor panel preview" width="380" />
</p>

## Features

- **Always-visible Status Bar** — Shows live balance (e.g. `Colab 320 CU`) and turns amber with live burn rate (`· 6.8/h`) while any GPU/TPU runtime is active. Click to refresh immediately.
- **4-Card KPI Header** — Current CU balance (with rolling cap progress bar and next expiration countdown), real-time burn rate (`CU/hr`), estimated runway (`L4`/`T4` or live rate), and active instance count with auto-ticking relative sync time.
- **Active Session Control** — Lists every running server-side and locally tracked runtime (`Hardware`, `Shape`, `Variant`, `Status`, `Endpoint`), including orphaned instances, with per-session **Stop** and two-step **Stop All** protection.
- **90-Day FIFO Expiration Countdown** — Since Google Colab's API does not expose per-batch expiration timestamps, Colab Monitor estimates FIFO expiration batches from your monthly plan allotment (`100` / `200` / `500` / `1000 CU`) and billing day (or auto-estimates from your earliest local `colab.log` record).
- **Real Account Accelerator Eligibility** — Reads `eligibleGpus`, `ineligibleGpus`, and `eligibleTpus` directly from `google-colab-cli`'s `/tun/m/ccu-info` log so you immediately know whether `G4` (96GB RTX PRO 6000 Blackwell), `A100`, `L4`, `T4`, `H100`, or `TPU v5e/v6e` are unlocked on your account.
- **Usage History Ledger** — Google Colab provides no line-item usage history; the worker persists up to 120 timestamped balance samples in Orca's plugin storage whenever balance, burn rate, or active instance count changes (or every 10 minutes when idle).
- **Low-Balance Notifications** — Sends a single desktop notification when balance drops below your configurable threshold.
- **Native Orca Components** — Built with Orca's build-less TSX components UI (`"ui": "components"`), adapting automatically to light and dark themes.

## Prerequisites

- **Orca** `>= 1.4.248`
- **Google Colab CLI** (`google-colab-cli`) installed and authorized via `colab whoami` (for example via [GeminiDock](https://github.com/hejingzhouai/geminidock)'s `setup-colab.sh` or `pip install google-colab-cli`)

## Quick Start

### Install from GitHub

```bash
orca plugin install https://github.com/Denszh/colab-monitor --json
```

Orca will print the exact capabilities and approval fingerprint (`--approve <fingerprint>`). Review the requested permissions and re-run with the printed flag to enable:

- `storage:own` — persist latest snapshot and up to 120 history samples
- `settings:own` — read/write refresh interval, threshold, monthly plan CU, and billing day
- `notifications:show` — send low-balance alerts

### Install from a local clone

```bash
git clone https://github.com/Denszh/colab-monitor.git
cd colab-monitor
orca plugin validate . --json
orca plugin install . --json
```

Open the panel anytime from Orca's sidebar or run:

```bash
orca plugin open Denszh.colab-monitor --panel colab-monitor
```

## Settings

All settings can be edited either in Orca **Settings → Plugins → Colab Monitor** or directly inside the panel's **Settings & Rules** tab:

| Key | Default | Description |
| :--- | :--- | :--- |
| `autoRefresh` | `true` | Enable background polling to keep the status bar updated |
| `refreshIntervalSec` | `300` | Poll interval (`60` / `180` / `300` / `900` / `1800` / `3600` seconds) |
| `lowBalanceThreshold` | `50` | Highlight balance in red and notify once when dropping below this value |
| `planMonthlyCu` | `200` | Monthly CU grant (`200` for Google AI Pro, `100` for Colab Pro, `500` for Pro+, `0` to disable) |
| `billingDay` | `0` | Monthly billing/grant day (`1–28`). `0` auto-estimates from local `colab.log` |
| `colabBinPath` | `""` | Optional custom path to the `colab` binary (auto-detected if empty) |

## How Expiration & Eligibility Work

- **Eligibility**: `google-colab-cli` logs the raw JSON response of `GET /tun/m/ccu-info` into `~/.config/colab-cli/colab.log`. Colab Monitor parses `eligibleGpus`, `ineligibleGpus`, and `eligibleTpus` from that local file without making extra API calls or touching credentials.
- **Expiration countdown**: Because Google Colab does not return grant timestamps in its API, batches are estimated via a 90-day FIFO model (allocating your current balance to the newest billing cycles first so the oldest remaining batch shows as expiring soonest). Setting your exact monthly billing day gives a much tighter estimate.

## Development & Verification

```bash
python3 scripts/check_repo.py
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
```

## Privacy & Security

- **100% local execution** — Calls your local `colab` binary using `execFile` (no shell interpolation) and reads `~/.config/colab-cli/colab.log` read-only.
- **Zero telemetry & zero third-party network calls** — No credentials, OAuth tokens, or usage data leave your machine.
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

[MIT](LICENSE) © 2026 Denszh
