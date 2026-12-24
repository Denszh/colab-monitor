<div align="center">

# Colab Monitor

**专为 Orca 打造的 Google Colab 算力余额、活跃 GPU/TPU 与过期倒计时监控面板**

<p>
  <a href="https://github.com/Denszh/colab-monitor/releases/latest"><img src="https://img.shields.io/badge/Version-v1.1.0-0F3A8A?style=for-the-badge&logo=github&logoColor=white" alt="Version v1.1.0" /></a>
  <a href="https://github.com/Denszh/colab-monitor/actions/workflows/ci.yml"><img src="https://github.com/Denszh/colab-monitor/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-3DA639?style=for-the-badge" alt="License MIT" /></a>
  <img src="https://img.shields.io/badge/Orca-%3E%3D1.4.248-0D9488?style=for-the-badge" alt="Orca >= 1.4.248" />
  <img src="https://img.shields.io/badge/Deps-Zero-4E4D49?style=for-the-badge" alt="Zero Dependencies" />
</p>

<p>
  <a href="README.md">English</a> ·
  <b>简体中文</b>
</p>

</div>

**Colab Monitor** 把 Google Colab 的算力状态原生集成进 [Orca](https://github.com/stablyai/orca) 侧边栏和底部状态栏——零第三方 npm 依赖、零抓包、不碰账号密码或 Cookie，纯本地调用官方 [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli)。

<p align="center">
  <img src="docs/preview.png" alt="Colab Monitor 面板预览" width="380" />
</p>

## 核心功能

- **底部状态栏常驻**：实时显示剩余 CU（如 `Colab 320 CU`）；有实例计费时自动切换橙色闪电并显示实时速率（`· 6.8/h`），点击立即刷新。
- **顶部 4 格核心指标**：**当前余额**（含 90 天滚存上限进度条与首批到期倒计时）、**实时速率**（`CU/hr`）、**预计续航**（计费中按实时速率算，空闲按 L4/T4 估算）、**活跃实例数**（带自动跳动的相对同步时间）。
- **活跃会话一键管理**：列出所有云端实例（含未命名的孤儿实例），展示 `Hardware`、`Shape`、`Variant`、`Status`、`Endpoint`，支持单卡「停止」与二次确认「一键释放全部实例」。
- **90 天 FIFO 过期倒计时**：Colab 官方 API 不返回每批到期日，本插件支持配置订阅每月发放 CU（`100` / `200` / `500` / `1000`）和每月到账日（或自动基于本机 `colab.log` 最早记录推算），按先进先出估算最快到期批次与剩余天数。
- **账号真实可用加速器**：自动从本机 `colab.log` 读取 `/tun/m/ccu-info` 返回的 `eligibleGpus`、`ineligibleGpus`、`eligibleTpus`，一眼看清你的账号是否解锁了 `G4`（96GB RTX PRO 6000 Blackwell）、`A100`、`L4`、`T4`、`H100` 与 TPU `V5E1`/`V6E1`。
- **本地余额采样账本**：补足 Google Colab 官方没有逐笔历史记录的短板——每当余额、速率或实例数变化时自动记录时间戳（平稳时每 10 分钟记一条，最多保存 120 条）。
- **低余额桌面通知**：余额首次跌破阈值时弹出一次桌面通知。
- **纯原生 Orca 组件**：无构建步骤 TSX 组件面板，自动适配明暗主题。

## 使用前提

- **Orca** `>= 1.4.248`
- 本机已安装并授权 **`google-colab-cli`**（已执行 `colab whoami`；例如通过 [GeminiDock](https://github.com/hejingzhouai/geminidock) 的 `setup-colab.sh` 或 `pip install google-colab-cli` 安装）

## 快速安装

### 从 GitHub 安装

```bash
orca plugin install https://github.com/Denszh/colab-monitor --json
```

Orca 会打印插件申请的权限与审批指纹（`--approve <fingerprint>`），确认无误后带上该参数执行即可启用：

- `storage:own`：在插件自有存储保存最新状态与最多 120 条历史采样
- `settings:own`：读写刷新间隔、低余额阈值、月度算力额度、到账日等设置
- `notifications:show`：低余额时发送桌面通知

### 从本地源码安装

```bash
git clone https://github.com/Denszh/colab-monitor.git
cd colab-monitor
orca plugin validate . --json
orca plugin install . --json
```

打开面板：

```bash
orca plugin open Denszh.colab-monitor --panel colab-monitor
```

## 设置项

可在 **Orca 设置 → 插件 → Colab Monitor** 或面板内的「设置与规则」页直接修改：

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `autoRefresh` | `true` | 开启后台定时刷新并同步底部状态栏 |
| `refreshIntervalSec` | `300` | 轮询间隔（`60` / `180` / `300` / `900` / `1800` / `3600` 秒） |
| `lowBalanceThreshold` | `50` | 低余额标红与系统通知阈值（CU） |
| `planMonthlyCu` | `200` | 每月发放算力（AI Pro 为 `200`，Colab Pro 为 `100`，Pro+ 为 `500`，`0` 关闭估算） |
| `billingDay` | `0` | 每月扣款/到账日（`1–28`）；`0` 表示按本机 `colab.log` 自动估算 |
| `colabBinPath` | `""` | 自定义 `colab` CLI 路径（留空自动探测） |

## 过期倒计时与显卡可用性说明

- **可用性名单**：`google-colab-cli` 会把 `GET /tun/m/ccu-info` 的原始响应写入 `~/.config/colab-cli/colab.log`，插件直接只读解析其中的 `eligibleGpus`、`ineligibleGpus` 和 `eligibleTpus`，不额外发起网络请求、不接触凭据。
- **过期倒计时**：因为官方接口不提供批次发放时间，插件按 **90 天滚动过期（FIFO 先发先扣）** 推算；在设置里填入你的每月实际扣款日后，估算结果会更准确。

## 本地开发与验证

```bash
python3 scripts/check_repo.py
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
```

## 隐私与安全

- **纯本地执行**：使用 `execFile` 直接调用本机 `colab` 二进制（无 Shell 拼接注入风险），只读解析 `~/.config/colab-cli/colab.log`。
- **零遥测、零第三方上传**：不读取 OAuth Token，不向任何第三方服务发送数据。
- 漏洞反馈请见 [SECURITY.md](SECURITY.md)。

## 开源协议

[MIT](LICENSE) © 2026 Denszh
