<div align="center">

<img src="media/cover.png" alt="Colab Monitor" width="100%" />

**专为 Orca 打造的 Google Colab 算力余额、活跃 GPU/TPU 与 90 天过期倒计时监控面板**

<p>
  <a href="https://orca.dev/plugins/denszh/colab-monitor"><img src="https://img.shields.io/badge/Orca-Plugin%20Directory-0D9488?style=for-the-badge&logo=github&logoColor=white" alt="Orca 插件市场" /></a>
  <a href="https://github.com/Denszh/colab-monitor/releases/latest"><img src="https://img.shields.io/badge/Version-v2.1.0-0F3A8A?style=for-the-badge&logo=github&logoColor=white" alt="Version v2.1.0" /></a>
  <a href="https://github.com/Denszh/colab-monitor/actions/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-passing-3DA639?style=for-the-badge" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3DA639?style=for-the-badge" alt="License MIT" /></a>
</p>

<p>
  <a href="README.md">English</a> ·
  <b>简体中文</b>
</p>

</div>

**Colab Monitor** 把 Google Colab 的算力状态原生集成进 [Orca](https://github.com/stablyai/orca) 侧边栏和底部状态栏——零第三方 npm 依赖、零抓包、不碰账号密码或 Cookie，纯本地调用官方 [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli)。

## 界面预览

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/screenshot-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="media/screenshot-light.png" />
  <img src="media/screenshot-dark.png" alt="Colab Monitor 概览与显卡续航矩阵预览" width="100%" />
</picture>

<p align="center">
  <img src="media/screenshot-trends.png" alt="Colab Monitor 趋势曲线、采样账本与实时设置预览" width="100%" />
</p>

## 核心特性（`v2.1.0`）

- **梯队一键开卡（Smart Fallback Launch）** — 选好优先级梯队（如 `G4 96GB → A100 80GB → A100 40GB → L4 → T4`）一次发起；遇到缺货（`502/503/504`）或未授权（`400`）自动无缝顺延下一档。
- **温和候补排队 + 无人认领自动止损** — 只想要 `G4` 或 `A100` 不想降级？每 2–5 分钟温和重试一次（严格 `>=120s` 且有次数上限，绝不暴力刷接口），抢到卡立刻桌面通知；若长时间未认领且 `IDLE` 则自动 `stop` 防白烧钱。
- **一键浏览器 / SSH / Agent 接力** — 已开出的卡支持一键在浏览器打开对应 Colab Notebook（`colab url` 格式）、复制 `colab ssh -s <name>` 或复制 Agent 派活语句。
- **24 小时放货成功率热力图 + 闲置超时预警** — 本地统计各小时段开卡成功率，避开高峰期无效碰壁；高价卡连续 `IDLE` 超时自动弹窗提醒。
- **原生 HTML 面板 + 多色渐变图表 + 90 天过期倒计时** — 继承 Orca 明暗主题，中英双语自适应，实时展示余额、可用加速器授权名单与 FIFO 到期批次。

## 使用前提

- **Orca** `>= 1.4.248`
- 本机已安装并授权 **`google-colab-cli`**（已执行 `colab whoami`；例如通过 [GeminiDock](https://github.com/hejingzhouai/geminidock) 的 `setup-colab.sh` 或 `pip install google-colab-cli` 安装）

## 快速安装

1. 打开 [Orca 插件市场页面](https://orca.dev/plugins/denszh/colab-monitor) 点击 **Open in Orca**，或在终端执行：

```bash
orca plugin install https://github.com/Denszh/colab-monitor#v2.1.0 --json
```

2. 核对提示的权限清单（`storage:own`、`settings:own`、`notifications:show`）后带上打印的 `--approve <fingerprint>` 确认安装。
3. 点击 Orca 底部状态栏的 **Colab**，或运行：

```bash
orca plugin open Denszh.colab-monitor --panel colab-monitor
```

## 本地开发与验证

```bash
python3 scripts/check_repo.py
node tools/shoot-media.mjs
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
```

## 隐私与安全

- **纯本地执行**：使用 `execFile` 直接调用本机 `colab` 二进制（无 Shell 拼接风险），只读解析 `~/.config/colab-cli/colab.log`。
- **零遥测、零第三方上传**：不读取 OAuth Token，不向任何第三方服务发送数据。
- 漏洞反馈请见 [SECURITY.md](SECURITY.md)。

## 开源协议

[MIT](LICENSE) © 2026 Denszh
