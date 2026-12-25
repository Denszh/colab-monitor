<div align="center">

<img src="media/cover.png" alt="Colab Monitor" width="100%" />

**专为 Orca 打造的 Google Colab 算力余额、活跃 GPU/TPU 与 90 天过期倒计时监控面板**

<p>
  <a href="https://orca.dev/plugins/denszh/colab-monitor"><img src="https://img.shields.io/badge/Orca-Plugin%20Directory-0D9488?style=for-the-badge&logo=github&logoColor=white" alt="Orca 插件市场" /></a>
  <a href="https://github.com/Denszh/colab-monitor/releases/latest"><img src="https://img.shields.io/badge/Version-v2.0.0-0F3A8A?style=for-the-badge&logo=github&logoColor=white" alt="Version v2.0.0" /></a>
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

## 核心特性（`v2.0.0`）

- **原生 HTML 面板 + 动效与语义色彩**：继承 Orca `--orca-*` 明暗主题变量，4 级健康色阶（`空闲` / `计费中` / `高负载` / `预警`）、信号条、呼吸状态灯、数字滚动跳动和丝滑分段 Tab 滑块。
- **多色渐变 SVG 图表 + 悬浮准星**：顶部实时 Sparkline 与趋势页余额折线图，支持鼠标悬浮查看任意采样点时间与余额。
- **状态栏常驻 + 点击直达**：底部状态栏显示 `Colab 320 CU`，计费中自动切换闪电图标与实时速率（`· 6.8/h`），点击直接打开监控面板并刷新。
- **可展开显卡续航矩阵**：按当前余额实时换算 `H100`、`G4 (96GB)`、`A100 (80/40GB)`、`L4`、`T4`、`TPU v6e-1` 可跑时长；点击任意一行展开架构/显存/带宽/BF16 算力并一键复制 `colab new` 启动命令。
- **90 天 FIFO 过期倒计时**：支持配置每月订阅额度（`100` / `200` / `500` / `1000 CU`）与扣款日（或自动基于本机 `colab.log` 最早记录推算），清晰展示每批剩余 CU 与倒计时。
- **账号真实可用加速器**：只读解析本机 `colab.log` 中的 `/tun/m/ccu-info` 响应，直接标出你账号解锁了哪些 GPU/TPU。
- **中英双语自适应**：跟随 Orca 界面语言或面板内一键切换 `English` / `简体中文`。

## 使用前提

- **Orca** `>= 1.4.248`
- 本机已安装并授权 **`google-colab-cli`**（已执行 `colab whoami`；例如通过 [GeminiDock](https://github.com/hejingzhouai/geminidock) 的 `setup-colab.sh` 或 `pip install google-colab-cli` 安装）

## 快速安装

1. 打开 [Orca 插件市场页面](https://orca.dev/plugins/denszh/colab-monitor) 点击 **Open in Orca**，或在终端执行：

```bash
orca plugin install https://github.com/Denszh/colab-monitor#v2.0.0 --json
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
