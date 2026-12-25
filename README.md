<div align="center">

<img src="media/cover.png" alt="Colab Monitor" width="100%" />

**Live Google Colab GPU/TPU & compute-unit monitor inside Orca**

<p>
  <a href="https://orca.dev/plugins/denszh/colab-monitor"><img src="https://img.shields.io/badge/Orca-Plugin%20Directory-0D9488?style=for-the-badge&logo=github&logoColor=white" alt="Orca Plugin Directory" /></a>
  <a href="https://github.com/Denszh/colab-monitor/releases/latest"><img src="https://img.shields.io/badge/Version-v2.1.1-0F3A8A?style=for-the-badge&logo=github&logoColor=white" alt="Version v2.1.1" /></a>
  <a href="https://github.com/Denszh/colab-monitor/actions/workflows/ci.yml"><img src="https://github.com/Denszh/colab-monitor/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3DA639?style=for-the-badge" alt="License MIT" /></a>
</p>

<p>
  <b>English</b> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

</div>

**Colab Monitor** brings live Google Colab resource visibility directly into [Orca](https://github.com/stablyai/orca) — zero external npm dependencies, no browser scraping, and no credential handling, powered purely by your local [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli).

## Screenshots

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/screenshot-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="media/screenshot-light.png" />
  <img src="media/screenshot-dark.png" alt="Colab Monitor overview and interactive GPU runway matrix" width="100%" />
</picture>

<p align="center">
  <img src="media/screenshot-trends.png" alt="Colab Monitor trends chart, sample ledger, and live preferences" width="100%" />
</p>

## Highlights (`v2.1.0`)

- **Smart GPU Fallback Launch** — Pick a priority ladder (e.g. `G4 96GB → A100 80GB → A100 40GB → L4 → T4`) and launch in one click; capacity (`502/503/504`) and entitlement (`400`) failures automatically cascade to the next tier.
- **Polite GPU Waitlist + Auto-Release** — Want `G4` or `A100` without downgrading? Queue politely every 2–5 minutes (`>=120s` interval, bounded attempts, never rate-limit-spamming), get a desktop alert on allocation, and auto-stop unclaimed `IDLE` runtimes so you never burn CU overnight.
- **One-Click Handoff** — Attach any running runtime directly to Colab in your browser (**Open Notebook** via `colab url` format), copy `colab ssh -s <name>`, or copy an Agent prompt for Codex/Claude/Antigravity.
- **24h GPU Availability Heatmap & Idle-Burn Alerts** — Track local allocation success rates by hour of day, and get notified if an `IDLE` GPU sits unused too long.
- **Native HTML Panel, Live Charts & 90-Day FIFO Countdown** — Multi-stop gradient SVG sparklines, bilingual UI (`English` / `简体中文`), unlocked accelerator badges, and 90-day FIFO expiration batches.

## Prerequisites

- **Orca** `>= 1.4.248`
- **Google Colab CLI** (`google-colab-cli`) installed and authorized via `colab whoami` (for example via [GeminiDock](https://github.com/hejingzhouai/geminidock)'s `setup-colab.sh` or `pip install google-colab-cli`)

## Quick Start

### Install from Orca Plugin Directory / GitHub

1. Open [Colab Monitor on Orca Plugins](https://orca.dev/plugins/denszh/colab-monitor) and click **Open in Orca**, or run:

```bash
orca plugin install https://github.com/Denszh/colab-monitor#v2.1.1 --json
```

2. Review the requested permissions (`storage:own`, `settings:own`, `notifications:show`) and confirm with the printed `--approve <fingerprint>` flag.
3. Click **Colab** in Orca's bottom status bar or run:

```bash
orca plugin open Denszh.colab-monitor --panel colab-monitor
```

## Development & Verification

```bash
python3 scripts/check_repo.py
node tools/shoot-media.mjs
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
```

## Privacy & Security

- **100% local execution** — Calls your local `colab` binary using `execFile` (never via a shell) and reads `~/.config/colab-cli/colab.log` read-only.
- **Zero telemetry & zero third-party network calls** — No credentials, OAuth tokens, or usage data leave your machine.
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

[MIT](LICENSE) © 2026 Denszh
