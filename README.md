<div align="center">

<img src="media/cover.png" alt="Colab Monitor" width="100%" />

**Live Google Colab GPU/TPU & compute-unit monitor inside Orca**

<p>
  <a href="https://orca.dev/plugins/denszh/colab-monitor"><img src="https://img.shields.io/badge/Orca-Plugin%20Directory-0D9488?style=for-the-badge&logo=github&logoColor=white" alt="Orca Plugin Directory" /></a>
  <a href="https://github.com/Denszh/colab-monitor/releases/latest"><img src="https://img.shields.io/badge/Version-v2.0.0-0F3A8A?style=for-the-badge&logo=github&logoColor=white" alt="Version v2.0.0" /></a>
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

## Highlights (`v2.0.0`)

- **Native HTML Panel with Live Motion & Color** — Built with Orca's `--orca-*` theme variables (`light` & `dark` adaptive), 4-tier semantic health colors (`Idle`, `Active`, `High Burn`, `Alert`), rising 4-bar signal pips, breathing burn indicators, and `requestAnimationFrame` count-up metrics.
- **Interactive Multi-Stop Gradient Charts** — Live CU balance sparkline and full Trends curve with hover crosshair tooltips, Y-axis ticks, and peak markers.
- **Always-Visible Status Bar** — Shows remaining CU (`Colab 320 CU`) and turns amber with live burn rate (`· 6.8/h`) whenever any GPU/TPU runtime is active. Click it anytime to open the panel and refresh.
- **Interactive GPU & TPU Runway Matrix** — Compare hourly cost and estimated runway across `H100`, `G4` (96GB Blackwell), `A100` (80GB/40GB), `L4`, `T4`, and `TPU v6e-1`. Click any row to expand full hardware specs and copy `colab new ...` in one click.
- **90-Day FIFO Expiration Countdown** — Estimates FIFO expiration batches from your monthly plan allotment (`100` / `200` / `500` / `1000 CU`) and billing day (or auto-estimates from your earliest local `colab.log` entry).
- **Real Account Accelerator Eligibility** — Reads `eligibleGpus`, `ineligibleGpus`, and `eligibleTpus` directly from `google-colab-cli`'s `/tun/m/ccu-info` log so you see at a glance which accelerators your account has unlocked.
- **Bilingual UI** — Follows Orca's locale automatically (`English` / `简体中文`) or switches cleanly in Settings.

## Prerequisites

- **Orca** `>= 1.4.248`
- **Google Colab CLI** (`google-colab-cli`) installed and authorized via `colab whoami` (for example via [GeminiDock](https://github.com/hejingzhouai/geminidock)'s `setup-colab.sh` or `pip install google-colab-cli`)

## Quick Start

### Install from Orca Plugin Directory / GitHub

1. Open [Colab Monitor on Orca Plugins](https://orca.dev/plugins/denszh/colab-monitor) and click **Open in Orca**, or run:

```bash
orca plugin install https://github.com/Denszh/colab-monitor#v2.0.0 --json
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
