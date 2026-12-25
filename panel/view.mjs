// Interactive HTML view for Colab Monitor (shared by Orca isolated frame and preview harness).
import { buildExpiryRatio, buildSparklineSvg, buildTrendChartSvg } from './charts.mjs'
import { formatRelativeTime, resolveLang, t } from './i18n.mjs'
import { animateNumbers, updateTabIndicator } from './motion.mjs'

const DAY_MS = 24 * 60 * 60 * 1000
const EXPIRATION_DAYS = 90

const LAUNCH_PRESETS = {
  'best-gpu': ['G4', 'A100-80', 'A100-40', 'L4', 'T4'],
  'big-vram': ['G4', 'A100-80', 'A100-40'],
  'value-gpu': ['L4', 'T4'],
  'g4-only': ['G4'],
  'a100-only': ['A100-80', 'A100-40']
}

const ALL_TIER_BUTTONS = [
  { id: 'G4', apiKey: 'G4', label: 'G4 96G' },
  { id: 'A100-80', apiKey: 'A100', label: 'A100 80G' },
  { id: 'A100-40', apiKey: 'A100', label: 'A100 40G' },
  { id: 'L4', apiKey: 'L4', label: 'L4 24G' },
  { id: 'T4', apiKey: 'T4', label: 'T4 16G' },
  { id: 'TPU-V6E1', apiKey: 'V6E1', label: 'TPU v6e' }
]

const ACCELERATORS = [
  {
    id: 'H100',
    apiKey: 'H100',
    label: 'H100',
    arch: 'Hopper',
    vram: '80 GB HBM3',
    bw: '3.35 TB/s',
    bf16: '989 TFLOPS',
    cli: 'colab new --gpu H100',
    rateMin: 18.0,
    rateMax: 18.0,
    noteEn: 'Fastest training & benchmarks (usually Pro+)',
    noteZh: '极速重算力（多限 Pro+）'
  },
  {
    id: 'G4',
    apiKey: 'G4',
    label: 'G4 (RTX PRO 6000)',
    arch: 'Blackwell',
    vram: '96 GB GDDR7',
    bw: '1.60 TB/s',
    bf16: '500 TFLOPS',
    cli: 'colab new --gpu G4',
    rateMin: 8.9,
    rateMax: 9.0,
    noteEn: 'Largest VRAM (96 GB) + native FP4/FP8',
    noteZh: '显存最大（96 GB）+ 原生 FP4/FP8'
  },
  {
    id: 'A100-80',
    apiKey: 'A100',
    label: 'A100 (80GB)',
    arch: 'Ampere',
    vram: '80 GB HBM2e',
    bw: '2.04 TB/s',
    bf16: '312 TFLOPS',
    cli: 'colab new --gpu A100 --high-mem',
    rateMin: 6.8,
    rateMax: 12.8,
    noteEn: 'LLM fine-tuning & high-memory training',
    noteZh: '大模型微调经典主力'
  },
  {
    id: 'A100-40',
    apiKey: 'A100',
    label: 'A100 (40GB)',
    arch: 'Ampere',
    vram: '40 GB HBM2e',
    bw: '1.56 TB/s',
    bf16: '312 TFLOPS',
    cli: 'colab new --gpu A100',
    rateMin: 5.3,
    rateMax: 6.8,
    noteEn: 'Medium-scale training & evaluations',
    noteZh: '中型训练与评测'
  },
  {
    id: 'L4',
    apiKey: 'L4',
    label: 'L4',
    arch: 'Ada Lovelace',
    vram: '24 GB GDDR6',
    bw: '300 GB/s',
    bf16: '121 TFLOPS',
    cli: 'colab new --gpu L4',
    rateMin: 1.5,
    rateMax: 3.0,
    noteEn: 'Best value workhorse for video, ASR & LoRA',
    noteZh: '性价比主力（音视频 / ASR / LoRA）'
  },
  {
    id: 'T4',
    apiKey: 'T4',
    label: 'T4',
    arch: 'Turing',
    vram: '16 GB GDDR6',
    bw: '320 GB/s',
    bf16: '65 TFLOPS (FP16)',
    cli: 'colab new --gpu T4',
    rateMin: 1.0,
    rateMax: 1.3,
    noteEn: 'Lowest burn rate for lightweight inference',
    noteZh: '最省额度，适合轻量推理'
  },
  {
    id: 'TPU-V6E1',
    apiKey: 'V6E1',
    label: 'TPU v6e-1',
    arch: 'Trillium',
    vram: '32 GB HBM3',
    bw: '1.64 TB/s',
    bf16: '918 TFLOPS',
    cli: 'colab new --tpu V6E1',
    rateMin: 2.0,
    rateMax: 3.5,
    noteEn: 'Near-H100 BF16 speed for JAX / XLA',
    noteZh: 'JAX/XLA 算力直逼 H100'
  }
]

const ICONS = {
  refresh:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>',
  external:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
  cloud:
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>',
  alert:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  zap:
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>',
  copy:
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
  rocket:
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/></svg>'
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function buildNotebookUrl(endpoint) {
  const host = 'https://colab.research.google.com'
  const backendPath = `/tun/m/${endpoint}`
  return `${host}/notebooks/empty.ipynb?dbu=${encodeURIComponent(backendPath)}#datalabBackendUrl=${host}${backendPath}`
}

function formatHours(hours) {
  if (!Number.isFinite(hours) || hours < 0) return '--'
  if (hours >= 100) return `${Math.round(hours)}h`
  if (hours >= 1) return `${hours.toFixed(1)}h`
  return `${Math.max(0, Math.round(hours * 60))}m`
}

function formatRateRange(balance, spec) {
  if (balance <= 0) return '0h'
  const minH = balance / spec.rateMax
  const maxH = balance / spec.rateMin
  if (Math.abs(spec.rateMax - spec.rateMin) < 0.05) return `~${formatHours(minH)}`
  return `${formatHours(minH)}–${formatHours(maxH)}`
}

function formatShortDate(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function getRecentGrantDates(nowMs, billingDay) {
  const clamped = Math.max(1, Math.min(28, Math.floor(billingDay)))
  const now = new Date(nowMs)
  const out = []
  for (let offset = 0; offset <= 3; offset++) {
    const dt = new Date(now.getFullYear(), now.getMonth() - offset, clamped, 0, 0, 0, 0)
    const ts = dt.getTime()
    if (ts <= nowMs && ts + EXPIRATION_DAYS * DAY_MS > nowMs) out.push(ts)
  }
  return out
}

function estimateExpiration(state) {
  const { balance, earliestObservedAt, settings } = state
  const monthlyCu = settings?.planMonthlyCu ?? 200
  const billingDay = settings?.billingDay ?? 0
  const nowMs = Date.now()
  if (balance === null || balance <= 0 || monthlyCu <= 0) return null

  const hasBillingDay = Number.isFinite(billingDay) && billingDay >= 1 && billingDay <= 28
  let grantDates
  let source
  if (hasBillingDay) {
    grantDates = getRecentGrantDates(nowMs, billingDay)
    source = 'billing_day'
  } else {
    const anchor = earliestObservedAt ?? nowMs
    const rawDates = getRecentGrantDates(nowMs, new Date(anchor).getDate())
    const filtered = rawDates.filter((ts) => ts >= anchor - DAY_MS)
    grantDates = filtered.length > 0 ? filtered : rawDates.slice(0, 1)
    source = 'observed'
  }
  if (grantDates.length === 0) return null

  let remaining = balance
  const batches = []
  for (const grantedAt of grantDates) {
    if (remaining <= 0.005) break
    const alloc = Math.min(monthlyCu, remaining)
    const expiresAt = grantedAt + EXPIRATION_DAYS * DAY_MS
    batches.push({
      grantedAt,
      expiresAt,
      remainingCu: Number(alloc.toFixed(2)),
      daysLeft: Math.max(0, Math.ceil((expiresAt - nowMs) / DAY_MS))
    })
    remaining -= alloc
  }
  if (remaining > 0.005 && batches.length > 0) {
    batches[0].remainingCu = Number((batches[0].remainingCu + remaining).toFixed(2))
  }
  batches.sort((a, b) => a.expiresAt - b.expiresAt)
  return {
    source,
    rollingCapCu: monthlyCu * 3,
    soonestExpiresAt: batches[0].expiresAt,
    soonestDaysLeft: batches[0].daysLeft,
    soonestCu: batches[0].remainingCu,
    batches
  }
}

function getHealth(state, expiry) {
  if (state.status === 'error') return 'critical'
  if (state.balance === null) return 'unknown'
  if (state.balance < (state.settings?.lowBalanceThreshold ?? 50)) return 'critical'
  const rate = state.usageRate ?? 0
  if (rate >= 5 || (expiry && expiry.soonestDaysLeft <= 14)) return 'strained'
  if (rate > 0 || state.activeAssignments > 0) return 'busy'
  return 'ok'
}

function computeHistoryStats(history) {
  if (!Array.isArray(history) || history.length === 0) {
    return { maxBal: null, minBal: null, totalSpent: 0, peakRate: 0 }
  }
  let maxBal = history[0].balance
  let minBal = history[0].balance
  let totalSpent = 0
  let peakRate = history[0].usageRate
  for (let i = 0; i < history.length; i++) {
    const s = history[i]
    if (s.balance > maxBal) maxBal = s.balance
    if (s.balance < minBal) minBal = s.balance
    if (s.usageRate > peakRate) peakRate = s.usageRate
    if (i > 0) {
      const diff = history[i - 1].balance - s.balance
      if (diff > 0) totalSpent += diff
    }
  }
  return { maxBal, minBal, totalSpent, peakRate }
}

function summarizeHeatmap(records, filter) {
  const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, ok: 0, total: 0, rate: null }))
  for (const r of records ?? []) {
    if (filter !== 'ALL' && r.tier !== filter) continue
    if (r.outcome === 'entitlement') continue
    const h = Math.max(0, Math.min(23, Math.floor(r.hour)))
    buckets[h].total += 1
    if (r.outcome === 'ok') buckets[h].ok += 1
  }
  for (const b of buckets) {
    b.rate = b.total > 0 ? b.ok / b.total : null
  }
  return buckets
}

export function mountColabView(root, options = {}) {
  const api = options.api
  const openExternal = options.openExternal ?? (() => {})
  const isPreview = options.preview === true
  let state = options.initialState ?? null
  let activeTab = options.initialTab ?? 'overview'
  let expandedGpu = options.initialExpandedGpu ?? null
  let selectedPreset = 'best-gpu'
  let selectedTiers = [...LAUNCH_PRESETS['best-gpu']]
  let heatmapFilter = 'ALL'
  let busyAction = null
  let confirmStopAll = false
  let toastText = null
  let toastTimer = 0
  let orcaLocale = options.initialLocale ?? 'en'
  let sparkPoints = []
  let trendPoints = []

  const prefersReduced = () =>
    isPreview ||
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  function showToast(text) {
    toastText = text
    if (toastTimer) clearTimeout(toastTimer)
    render(true)
    toastTimer = setTimeout(() => {
      toastText = null
      render(true)
    }, 2200)
  }

  function lang() {
    return resolveLang(state?.settings?.language, orcaLocale)
  }

  async function doRefresh() {
    if (!api || busyAction) return
    busyAction = 'refresh'
    render(true)
    try {
      state = await api.request('colab.refresh', { silent: false, locale: orcaLocale })
      showToast(t(lang(), 'toast.refreshed'))
    } finally {
      busyAction = null
      render(false)
    }
  }

  async function doLaunch(mode, tiersOverride) {
    if (!api || busyAction) return
    const tiers = tiersOverride ?? selectedTiers
    if (tiers.length === 0) return
    busyAction = mode === 'waitlist' ? 'waitlist' : 'launch'
    render(true)
    try {
      state = await api.request('colab.launch', { tiers, mode })
      showToast(t(lang(), mode === 'waitlist' ? 'toast.waitStarted' : 'toast.launchDone'))
    } finally {
      busyAction = null
      render(false)
    }
  }

  async function doCancelWaitlist() {
    if (!api) return
    state = await api.request('colab.cancelWaitlist')
    showToast(t(lang(), 'toast.waitCancelled'))
  }

  async function doClaimSession(endpoint) {
    if (!api) return
    state = await api.request('colab.claimSession', { endpoint })
    showToast(t(lang(), 'toast.claimed'))
  }

  async function doStopOne(target) {
    if (!api || busyAction) return
    busyAction = `stop:${target}`
    render(true)
    try {
      state = await api.request('colab.stopSession', { target })
      showToast(t(lang(), 'toast.stopped'))
    } finally {
      busyAction = null
      render(false)
    }
  }

  async function doStopAll() {
    if (!api || busyAction) return
    confirmStopAll = false
    busyAction = 'stop-all'
    render(true)
    try {
      state = await api.request('colab.stopAll')
      showToast(t(lang(), 'toast.stopped'))
    } finally {
      busyAction = null
      render(false)
    }
  }

  async function doClearHistory() {
    if (!api) return
    state = await api.request('colab.clearHistory')
    showToast(t(lang(), 'toast.cleared'))
  }

  async function doClearAvailability() {
    if (!api) return
    state = await api.request('colab.clearAvailability')
    showToast(t(lang(), 'toast.cleared'))
  }

  async function doPatchSettings(patch) {
    if (!api) return
    state = await api.request('colab.updateSettings', patch)
    render(true)
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    showToast(t(lang(), 'toast.copied', { text }))
  }

  function renderOverview(l, expiry) {
    const balance = state.balance
    const sessions = Array.isArray(state.sessions) ? state.sessions : []
    const ineligible = new Set(state.eligibility?.ineligibleGpus ?? [])
    const eligible = state.eligibility?.eligibleGpus ?? []
    const eligibleTpus = state.eligibility?.eligibleTpus ?? []
    const idleMap = state.idleSinceByEndpoint ?? {}
    const waitlist = state.waitlist
    const maxHours = Math.max(100, ...ACCELERATORS.map((a) => (balance ?? 0) / a.rateMin))

    const sessionsHtml =
      sessions.length === 0 && state.activeAssignments === 0
        ? `<div class="cm-empty">
             <div class="cm-empty-icon">${ICONS.cloud}</div>
             <div class="cm-empty-title">${esc(t(l, 'sessions.emptyTitle'))}</div>
             <div class="cm-empty-body">${esc(t(l, 'sessions.emptyBody'))}</div>
           </div>`
        : `<div class="cm-stack">
            ${sessions
              .map((s) => {
                const target = s.isOrphan ? s.endpoint : s.name
                const stopping = busyAction === `stop:${target}`
                const isBusy = String(s.status ?? '').toUpperCase().startsWith('BUSY')
                const idleStart = idleMap[s.endpoint]
                const idleMins =
                  !isBusy && typeof idleStart === 'number'
                    ? Math.max(0, Math.floor((Date.now() - idleStart) / 60_000))
                    : 0
                const agentPrompt =
                  l === 'zh-CN'
                    ? `使用 Colab 会话 ${target} (${s.hardware}) 执行任务`
                    : `Run this task on Colab session ${target} (${s.hardware})`
                return `<div class="cm-session-card" data-health="${isBusy ? 'strained' : 'busy'}">
                  <div class="cm-session-top">
                    <span class="cm-session-name">${esc(s.isOrphan ? t(l, 'sessions.unnamed') : s.name)}</span>
                    <button class="cm-btn cm-btn--danger" data-act="stop-one" data-target="${esc(target)}" ${busyAction ? 'disabled' : ''}>
                      ${esc(stopping ? t(l, 'action.stopping') : t(l, 'action.stop'))}
                    </button>
                  </div>
                  <div class="cm-chips">
                    <span class="cm-chip ${isBusy ? 'cm-chip--busy' : 'cm-chip--ok'}">${esc(s.status ?? 'ACTIVE')}</span>
                    <span class="cm-chip">${esc(s.hardware)}</span>
                    <span class="cm-chip">${esc(s.shape)}</span>
                    ${!isBusy && idleMins >= 1 ? `<span class="cm-chip cm-chip--busy">${esc(t(l, 'sessions.idleFor', { mins: idleMins }))}</span>` : ''}
                  </div>
                  <div class="cm-endpoint">${esc(s.endpoint)}</div>
                  <div class="cm-action-strip">
                    <button class="cm-btn cm-btn--accent" data-act="open-nb" data-endpoint="${esc(s.endpoint)}">${ICONS.external} ${esc(t(l, 'action.openNotebook'))}</button>
                    <button class="cm-btn" data-act="copy" data-copy="colab ssh -s ${esc(target)}">${ICONS.copy} ${esc(t(l, 'action.copySsh'))}</button>
                    <button class="cm-btn" data-act="copy" data-copy="${esc(agentPrompt)}">${ICONS.copy} ${esc(t(l, 'action.copyAgent'))}</button>
                  </div>
                </div>`
              })
              .join('')}
            <div class="cm-btn-row">
              ${
                confirmStopAll
                  ? `<button class="cm-btn cm-btn--ghost" data-act="cancel-stop-all">${esc(t(l, 'action.cancel'))}</button>
                     <button class="cm-btn cm-btn--danger-solid" data-act="confirm-stop-all" ${busyAction ? 'disabled' : ''}>${esc(t(l, 'action.confirmStopAll'))}</button>`
                  : `<button class="cm-btn cm-btn--danger" data-act="ask-stop-all" ${busyAction ? 'disabled' : ''}>${esc(t(l, 'action.stopAll'))}</button>`
              }
            </div>
          </div>`

    const waitRemainingSec =
      waitlist?.nextRetryAt ? Math.max(0, Math.ceil((waitlist.nextRetryAt - Date.now()) / 1000)) : 0
    const waitlistHtml = waitlist
      ? `<div class="cm-wait-banner">
          <div>
            <div class="cm-wait-title">${esc(
              waitlist.active
                ? t(l, 'launch.waitActive', { attempt: waitlist.attempt, max: waitlist.maxAttempts })
                : t(l, 'launch.waitDone', { msg: waitlist.lastMessage ?? '' })
            )}</div>
            <div class="cm-wait-sub" data-wait-sub>${esc(
              waitlist.tryingTier
                ? t(l, 'launch.waitTrying', { tier: waitlist.tryingTier })
                : waitlist.active
                  ? t(l, 'launch.waitNext', { sec: waitRemainingSec, msg: waitlist.lastMessage ?? '' })
                  : waitlist.tiers.join(' → ')
            )}</div>
          </div>
          ${
            waitlist.active
              ? `<button class="cm-btn cm-btn--danger" data-act="cancel-waitlist">${esc(t(l, 'action.cancelWaitlist'))}</button>`
              : ''
          }
        </div>`
      : ''

    const launcherHtml = `<section class="cm-card">
      <div class="cm-card-head">
        <h2 class="cm-card-title">${esc(t(l, 'launch.title'))}</h2>
        <span class="cm-card-sub">${esc(t(l, 'launch.sub'))}</span>
      </div>
      <div class="cm-launch-bar">
        <select class="cm-select" data-launch-preset style="flex:1 1 180px;max-width:none">
          <option value="best-gpu" ${selectedPreset === 'best-gpu' ? 'selected' : ''}>${esc(t(l, 'launch.presetBest'))}</option>
          <option value="big-vram" ${selectedPreset === 'big-vram' ? 'selected' : ''}>${esc(t(l, 'launch.presetBig'))}</option>
          <option value="value-gpu" ${selectedPreset === 'value-gpu' ? 'selected' : ''}>${esc(t(l, 'launch.presetValue'))}</option>
          <option value="g4-only" ${selectedPreset === 'g4-only' ? 'selected' : ''}>${esc(t(l, 'launch.presetG4'))}</option>
          <option value="a100-only" ${selectedPreset === 'a100-only' ? 'selected' : ''}>${esc(t(l, 'launch.presetA100'))}</option>
        </select>
      </div>
      <div class="cm-tier-grid" aria-label="${esc(t(l, 'launch.tiersLabel'))}">
        ${ALL_TIER_BUTTONS.map((tb) => {
          const locked = ineligible.has(tb.apiKey)
          const active = !locked && selectedTiers.includes(tb.id)
          return `<button class="cm-tier-pill" data-act="toggle-tier" data-tier="${esc(tb.id)}" aria-pressed="${active}" ${locked ? 'disabled' : ''}>${active ? '✓ ' : ''}${esc(tb.label)}</button>`
        }).join('')}
      </div>
      <div class="cm-launch-bar">
        <button class="cm-btn cm-btn--primary" data-act="launch-once" ${busyAction || selectedTiers.length === 0 ? 'disabled' : ''}>
          ${ICONS.rocket} ${esc(busyAction === 'launch' ? t(l, 'action.launching') : t(l, 'action.launchOnce'))}
        </button>
        <button class="cm-btn cm-btn--accent" data-act="launch-waitlist" ${busyAction || waitlist?.active || selectedTiers.length === 0 ? 'disabled' : ''}>
          ${ICONS.refresh} ${esc(t(l, 'action.waitlist'))}
        </button>
      </div>
      ${waitlistHtml}
    </section>`

    const expiryCardHtml = expiry
      ? `<section class="cm-card">
          <div class="cm-card-head">
            <h2 class="cm-card-title">${esc(t(l, 'expiry.title'))}</h2>
            <span class="cm-card-sub">${esc(
              expiry.source === 'billing_day'
                ? t(l, 'expiry.subBilling', {
                    day: state.settings.billingDay,
                    monthly: state.settings.planMonthlyCu
                  })
                : t(l, 'expiry.subAuto')
            )}</span>
          </div>
          ${expiry.batches
            .map((b) => {
              const { pct, tone } = buildExpiryRatio(b.daysLeft)
              return `<div class="cm-exp-row" data-health="${tone}">
                <div class="cm-exp-top">
                  <span>${esc(formatShortDate(b.grantedAt))} → <strong>${esc(formatShortDate(b.expiresAt))}</strong></span>
                  <span class="cm-num"><strong>${b.remainingCu.toFixed(1)} CU</strong> · <span style="color:var(--cm-tone)">${esc(t(l, 'expiry.daysLeft', { days: b.daysLeft }))}</span></span>
                </div>
                <div class="cm-exp-bar"><div class="cm-exp-fill" style="width:${pct}%"></div></div>
              </div>`
            })
            .join('')}
        </section>`
      : ''

    const eligCardHtml = state.eligibility
      ? `<section class="cm-card">
          <div class="cm-card-head">
            <h2 class="cm-card-title">${esc(t(l, 'elig.title'))}</h2>
            <span class="cm-card-sub">${esc(t(l, 'elig.sub'))}</span>
          </div>
          <div class="cm-chips">
            ${eligible.map((g) => `<span class="cm-chip cm-chip--ok">✓ ${esc(g)}</span>`).join('')}
            ${state.eligibility.ineligibleGpus
              .map((g) => `<span class="cm-chip cm-chip--locked">✕ ${esc(t(l, 'elig.locked', { gpu: g }))}</span>`)
              .join('')}
            ${eligibleTpus.map((tpu) => `<span class="cm-chip cm-chip--tpu">TPU ${esc(tpu)}</span>`).join('')}
          </div>
        </section>`
      : ''

    const matrixHtml = `<section class="cm-card">
      <div class="cm-card-head">
        <h2 class="cm-card-title">${esc(t(l, 'matrix.title'))}</h2>
        <span class="cm-card-sub">${esc(t(l, 'matrix.sub'))}</span>
      </div>
      <div class="cm-stack" style="gap:4px">
        ${ACCELERATORS.map((spec) => {
          const locked = ineligible.has(spec.apiKey)
          const expanded = expandedGpu === spec.id
          const hrsText = locked
            ? t(l, 'matrix.unavailable')
            : balance === null
              ? '--'
              : formatRateRange(balance, spec)
          const rateText =
            Math.abs(spec.rateMax - spec.rateMin) < 0.05
              ? `${spec.rateMin.toFixed(1)}/h`
              : `${spec.rateMin.toFixed(1)}–${spec.rateMax.toFixed(1)}/h`
          const fillScale = locked || balance === null ? 0 : Math.min(1, balance / spec.rateMin / maxHours)
          return `<div class="cm-gpu-row ${locked ? 'cm-gpu-row--locked' : ''}" data-expanded="${expanded}">
            <button class="cm-gpu-trigger" data-act="toggle-gpu" data-gpu="${esc(spec.id)}" aria-expanded="${expanded}">
              <div class="cm-gpu-main">
                <span class="cm-gpu-name-wrap">
                  <span class="cm-gpu-name">${esc(spec.label)}</span>
                  <span class="cm-gpu-vram">${esc(spec.vram)}</span>
                </span>
                <span class="cm-gpu-right cm-num">
                  <span class="cm-gpu-rate">${esc(rateText)}</span>
                  <span class="cm-gpu-hours">${esc(hrsText)}</span>
                </span>
              </div>
              <div class="cm-gpu-track">
                <div class="cm-gpu-fill" data-tier="${esc(spec.id)}" style="transform:scaleX(${fillScale.toFixed(3)})"></div>
              </div>
            </button>
            <div class="cm-gpu-drawer">
              <div class="cm-gpu-drawer-inner">
                <div class="cm-gpu-specs">
                  <div class="cm-spec-grid">
                    <div><div class="cm-spec-k">${esc(t(l, 'matrix.arch'))}</div><div class="cm-spec-v">${esc(spec.arch)}</div></div>
                    <div><div class="cm-spec-k">${esc(t(l, 'matrix.bw'))}</div><div class="cm-spec-v">${esc(spec.bw)}</div></div>
                    <div><div class="cm-spec-k">${esc(t(l, 'matrix.bf16'))}</div><div class="cm-spec-v">${esc(spec.bf16)}</div></div>
                    <div><div class="cm-spec-k">${esc(t(l, 'matrix.rate'))}</div><div class="cm-spec-v">${esc(rateText)}</div></div>
                  </div>
                  <div style="color:var(--cm-muted-fg);margin-bottom:6px">${esc(l === 'zh-CN' ? spec.noteZh : spec.noteEn)}</div>
                  <div class="cm-cli-bar">
                    <span>${esc(spec.cli)}</span>
                    <div style="display:flex;gap:4px">
                      ${!locked ? `<button class="cm-btn cm-btn--primary" data-act="launch-tier" data-tier="${esc(spec.id)}" ${busyAction ? 'disabled' : ''}>${ICONS.rocket}</button>` : ''}
                      <button class="cm-btn" data-act="copy" data-copy="${esc(spec.cli)}">${ICONS.copy} ${esc(t(l, 'action.copy'))}</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>`
        }).join('')}
      </div>
    </section>`

    return `<div class="cm-stack">
      <section class="cm-card">
        <div class="cm-card-head">
          <h2 class="cm-card-title">${esc(t(l, 'sessions.title', { count: sessions.length || state.activeAssignments }))}</h2>
        </div>
        ${sessionsHtml}
      </section>
      ${launcherHtml}
      ${expiryCardHtml}
      ${eligCardHtml}
      ${matrixHtml}
    </div>`
  }

  function renderTrend(l) {
    const history = Array.isArray(state.history) ? state.history : []
    const avail = Array.isArray(state.availability) ? state.availability : []
    const stats = computeHistoryStats(history)
    const trend = buildTrendChartSvg(history)
    trendPoints = trend.points
    const buckets = summarizeHeatmap(avail, heatmapFilter)

    const rows = []
    for (let i = history.length - 1; i >= Math.max(0, history.length - 30); i--) {
      const cur = history[i]
      const prev = i > 0 ? history[i - 1] : null
      const diff = prev ? cur.balance - prev.balance : 0
      const deltaStr = !prev || Math.abs(diff) < 0.01 ? '—' : diff > 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)
      const deltaColor = diff < -0.01 ? 'var(--cm-busy)' : diff > 0.01 ? 'var(--cm-ok)' : 'var(--cm-muted-fg)'
      rows.push(`<tr>
        <td>${esc(formatRelativeTime(l, cur.at))}</td>
        <td class="cm-num-col">${cur.balance.toFixed(2)}</td>
        <td class="cm-num-col" style="color:${deltaColor}">${esc(deltaStr)}</td>
        <td class="cm-num-col">${cur.usageRate.toFixed(2)}</td>
        <td class="cm-num-col">${cur.activeAssignments}</td>
      </tr>`)
    }

    return `<div class="cm-stack">
      <section class="cm-card">
        <div class="cm-card-head">
          <h2 class="cm-card-title">${esc(t(l, 'trend.statsTitle'))}</h2>
          <span class="cm-card-sub">${esc(t(l, 'trend.statsSub'))}</span>
        </div>
        <div class="cm-kv-grid cm-num">
          <div class="cm-kv-item"><div class="cm-spec-k">${esc(t(l, 'trend.samples'))}</div><div class="cm-spec-v">${history.length}</div></div>
          <div class="cm-kv-item"><div class="cm-spec-k">${esc(t(l, 'trend.spent'))}</div><div class="cm-spec-v" style="color:${stats.totalSpent > 0 ? 'var(--cm-busy)' : 'var(--cm-ok)'}">${stats.totalSpent.toFixed(2)} CU</div></div>
          <div class="cm-kv-item"><div class="cm-spec-k">${esc(t(l, 'trend.high'))}</div><div class="cm-spec-v">${stats.maxBal === null ? '--' : `${stats.maxBal.toFixed(2)} CU`}</div></div>
          <div class="cm-kv-item"><div class="cm-spec-k">${esc(t(l, 'trend.peakRate'))}</div><div class="cm-spec-v">${stats.peakRate.toFixed(2)} /hr</div></div>
        </div>
      </section>

      <section class="cm-card">
        <div class="cm-card-head">
          <h2 class="cm-card-title">${esc(t(l, 'heatmap.title'))}</h2>
          <div style="display:flex;gap:4px;align-items:center">
            <select class="cm-select" data-hm-filter style="padding:2px 6px;font-size:10.5px">
              <option value="ALL" ${heatmapFilter === 'ALL' ? 'selected' : ''}>${esc(t(l, 'heatmap.all'))}</option>
              <option value="G4" ${heatmapFilter === 'G4' ? 'selected' : ''}>G4</option>
              <option value="A100-80" ${heatmapFilter === 'A100-80' ? 'selected' : ''}>A100 80G</option>
              <option value="A100-40" ${heatmapFilter === 'A100-40' ? 'selected' : ''}>A100 40G</option>
              <option value="L4" ${heatmapFilter === 'L4' ? 'selected' : ''}>L4</option>
            </select>
            ${avail.length > 0 ? `<button class="cm-btn cm-btn--ghost" style="padding:2px 6px;font-size:10.5px" data-act="clear-avail">${esc(t(l, 'heatmap.clear'))}</button>` : ''}
          </div>
        </div>
        ${
          avail.length === 0
            ? `<div class="cm-empty-body" style="color:var(--cm-muted-fg)">${esc(t(l, 'heatmap.empty'))}</div>`
            : `<div class="cm-heatmap">
                ${buckets
                  .map((b) => {
                    const rateCls =
                      b.rate === null ? 'none' : b.rate >= 0.65 ? 'high' : b.rate >= 0.25 ? 'mid' : 'low'
                    const title =
                      b.total === 0
                        ? `${String(b.hour).padStart(2, '0')}:00 — 0`
                        : `${String(b.hour).padStart(2, '0')}:00 — ${b.ok}/${b.total} (${Math.round(b.rate * 100)}%)`
                    return `<div class="cm-hm-cell" data-rate="${rateCls}" title="${esc(title)}"></div>`
                  })
                  .join('')}
              </div>
              <div class="cm-hm-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>`
        }
      </section>

      <section class="cm-card">
        <div class="cm-card-head">
          <h2 class="cm-card-title">${esc(t(l, 'trend.chartTitle'))}</h2>
          ${trend.peakBalance !== undefined ? `<span class="cm-card-sub cm-num">Peak ${trend.peakBalance.toFixed(1)} CU</span>` : ''}
        </div>
        ${
          trend.svg
            ? `<div class="cm-trend-wrap" data-chart="trend">
                 ${trend.svg}
                 <div class="cm-chart-crosshair" hidden></div>
                 <div class="cm-chart-tip" hidden></div>
                 <div class="cm-trend-axis cm-num">
                   <span>${esc(formatRelativeTime(l, history[0].at))}</span>
                   <span>${trend.minVal.toFixed(1)} – ${trend.maxVal.toFixed(1)} CU</span>
                 </div>
               </div>`
            : `<div class="cm-empty-body" style="padding:12px 0;color:var(--cm-muted-fg)">${esc(t(l, 'trend.chartEmpty'))}</div>`
        }
      </section>

      <section class="cm-card">
        <div class="cm-card-head">
          <h2 class="cm-card-title">${esc(t(l, 'trend.logTitle'))}</h2>
          ${history.length > 0 ? `<button class="cm-btn cm-btn--ghost" data-act="clear-history">${esc(t(l, 'action.clearHistory'))}</button>` : ''}
        </div>
        ${
          rows.length === 0
            ? `<div class="cm-empty-body" style="color:var(--cm-muted-fg)">${esc(t(l, 'trend.logEmpty'))}</div>`
            : `<table class="cm-table">
                <thead><tr>
                  <th>${esc(t(l, 'trend.colTime'))}</th>
                  <th class="cm-num-col">${esc(t(l, 'trend.colBalance'))}</th>
                  <th class="cm-num-col">${esc(t(l, 'trend.colDelta'))}</th>
                  <th class="cm-num-col">${esc(t(l, 'trend.colRate'))}</th>
                  <th class="cm-num-col">${esc(t(l, 'trend.colActive'))}</th>
                </tr></thead>
                <tbody>${rows.join('')}</tbody>
              </table>`
        }
      </section>
    </div>`
  }

  function renderSettings(l) {
    const s = state.settings
    const billingOpts = [
      `<option value="0" ${s.billingDay === 0 ? 'selected' : ''}>${esc(t(l, 'settings.billingAuto'))}</option>`,
      ...Array.from({ length: 28 }, (_, i) => {
        const d = i + 1
        return `<option value="${d}" ${s.billingDay === d ? 'selected' : ''}>${esc(t(l, 'settings.billingDayN', { day: d }))}</option>`
      })
    ].join('')

    return `<div class="cm-stack">
      <section class="cm-card">
        <div class="cm-card-head">
          <h2 class="cm-card-title">${esc(t(l, 'settings.title'))}</h2>
          <span class="cm-card-sub">${esc(t(l, 'settings.sub'))}</span>
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.language'))}</span>
          <select class="cm-select" data-setting="language">
            <option value="auto" ${s.language === 'auto' ? 'selected' : ''}>Follow Orca</option>
            <option value="en" ${s.language === 'en' ? 'selected' : ''}>English</option>
            <option value="zh-CN" ${s.language === 'zh-CN' ? 'selected' : ''}>简体中文</option>
          </select>
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.autoRefresh'))}</span>
          <input type="checkbox" data-setting="autoRefresh" ${s.autoRefresh ? 'checked' : ''} />
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.interval'))}</span>
          <select class="cm-select" data-setting="refreshIntervalSec" ${!s.autoRefresh ? 'disabled' : ''}>
            ${[
              [60, '1 min / 1 分钟'],
              [180, '3 min / 3 分钟'],
              [300, '5 min / 5 分钟'],
              [900, '15 min / 15 分钟'],
              [1800, '30 min / 30 分钟'],
              [3600, '1 hr / 1 小时']
            ]
              .map(([v, lbl]) => `<option value="${v}" ${s.refreshIntervalSec === v ? 'selected' : ''}>${lbl}</option>`)
              .join('')}
          </select>
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.threshold'))}</span>
          <select class="cm-select" data-setting="lowBalanceThreshold">
            ${[20, 50, 100, 150]
              .map((v) => `<option value="${v}" ${Math.round(s.lowBalanceThreshold) === v ? 'selected' : ''}>${v} CU</option>`)
              .join('')}
          </select>
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.idleAlert'))}</span>
          <select class="cm-select" data-setting="idleAlertMinutes">
            ${[
              [0, 'Off / 关闭'],
              [10, '10 min / 10 分钟'],
              [15, '15 min / 15 分钟'],
              [30, '30 min / 30 分钟'],
              [60, '60 min / 60 分钟']
            ]
              .map(([v, lbl]) => `<option value="${v}" ${(s.idleAlertMinutes ?? 15) === v ? 'selected' : ''}>${lbl}</option>`)
              .join('')}
          </select>
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.waitInterval'))}</span>
          <select class="cm-select" data-setting="waitlistIntervalSec">
            ${[
              [120, '2 min / 2 分钟'],
              [180, '3 min / 3 分钟'],
              [300, '5 min / 5 分钟']
            ]
              .map(([v, lbl]) => `<option value="${v}" ${(s.waitlistIntervalSec ?? 180) === v ? 'selected' : ''}>${lbl}</option>`)
              .join('')}
          </select>
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.autoRelease'))}</span>
          <select class="cm-select" data-setting="waitlistAutoReleaseMin">
            ${[
              [0, 'Off / 关闭'],
              [10, '10 min / 10 分钟'],
              [15, '15 min / 15 分钟'],
              [30, '30 min / 30 分钟']
            ]
              .map(([v, lbl]) => `<option value="${v}" ${(s.waitlistAutoReleaseMin ?? 15) === v ? 'selected' : ''}>${lbl}</option>`)
              .join('')}
          </select>
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.monthly'))}</span>
          <select class="cm-select" data-setting="planMonthlyCu">
            ${[
              [0, 'Off / 关闭'],
              [100, '100 CU (Pro)'],
              [200, '200 CU (AI Pro)'],
              [500, '500 CU (Pro+)'],
              [1000, '1000 CU']
            ]
              .map(([v, lbl]) => `<option value="${v}" ${s.planMonthlyCu === v ? 'selected' : ''}>${lbl}</option>`)
              .join('')}
          </select>
        </div>
        <div class="cm-setting-row">
          <span>${esc(t(l, 'settings.billingDay'))}</span>
          <select class="cm-select" data-setting="billingDay" ${s.planMonthlyCu <= 0 ? 'disabled' : ''}>
            ${billingOpts}
          </select>
        </div>
      </section>

      <section class="cm-card">
        <div class="cm-card-head">
          <h2 class="cm-card-title">${esc(t(l, 'settings.cliTitle'))}</h2>
          <button class="cm-btn" data-act="copy" data-copy="colab stop --all">${ICONS.copy} colab stop --all</button>
        </div>
        <pre class="cm-code-block">colab usage            # Check balance & live burn rate
colab sessions         # List active cloud runtimes
colab run ./script.py  # One-shot run (auto-stops VM)
colab stop --all       # Terminate all active sessions
colab whoami           # Check or refresh OAuth login</pre>
      </section>

      <div class="cm-callout" data-health="ok">
        <div class="cm-callout-icon">${ICONS.alert}</div>
        <div>
          <div class="cm-callout-title">${esc(t(l, 'settings.rulesTitle'))}</div>
          <div class="cm-callout-body">
            <div>• ${esc(t(l, 'settings.rule1'))}</div>
            <div>• ${esc(t(l, 'settings.rule2'))}</div>
            <div>• ${esc(t(l, 'settings.rule3'))}</div>
          </div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:var(--cm-muted-fg)">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t(l, 'settings.cliPath'))}: ${esc(state.colabPath ?? t(l, 'settings.cliMissing'))}</span>
        <button class="cm-btn" data-act="open-web">${ICONS.external} ${esc(t(l, 'action.openWeb'))}</button>
      </div>
    </div>`
  }

  function render(instantTabs = false) {
    const l = lang()
    if (!state) {
      root.innerHTML = `<div class="cm-empty" style="padding:36px 12px"><div class="cm-empty-title">${esc(t(l, 'app.loading'))}</div></div>`
      return
    }

    const expiry = estimateExpiration(state)
    const health = getHealth(state, expiry)
    const rate = state.usageRate ?? 0
    const balance = state.balance
    const rollingCap = state.settings.planMonthlyCu > 0 ? state.settings.planMonthlyCu * 3 : 600
    const capPct = balance !== null ? Math.min(100, Math.round((balance / rollingCap) * 100)) : 0
    const spark = buildSparklineSvg(state.history, { threshold: state.settings.lowBalanceThreshold })
    sparkPoints = spark.points

    const runwayText =
      balance === null ? '--' : rate > 0 ? `~${formatHours(balance / rate)}` : `L4 ~${formatHours(balance / 2.2)}`
    const runwaySub =
      balance === null
        ? t(l, 'sync.never')
        : rate > 0
          ? t(l, 'hero.runwayLive')
          : t(l, 'hero.runwayIdle', { l4: formatHours(balance / 2.2), t4: formatHours(balance / 1.15) })

    const syncLabel =
      busyAction === 'refresh' || state.refreshing
        ? t(l, 'sync.syncing')
        : state.lastUpdated
          ? t(l, 'sync.updated', { time: formatRelativeTime(l, state.lastUpdated) })
          : t(l, 'sync.never')

    const alerts = []
    if (state.pendingClaim) {
      const claim = state.pendingClaim
      const leftMins = Math.max(1, Math.ceil((claim.autoReleaseAt - Date.now()) / 60_000))
      alerts.push(`<div class="cm-callout" data-health="ok">
        <div class="cm-callout-icon">${ICONS.rocket}</div>
        <div style="flex:1 1 auto">
          <div class="cm-callout-title">${esc(t(l, 'claim.title', { hw: claim.hardware }))}</div>
          <div class="cm-callout-body">${esc(t(l, 'claim.body', { name: claim.sessionName, mins: leftMins }))}</div>
          <div class="cm-action-strip">
            <button class="cm-btn cm-btn--primary" data-act="claim-keep" data-endpoint="${esc(claim.endpoint)}">${esc(t(l, 'action.keepRunning'))}</button>
            <button class="cm-btn cm-btn--accent" data-act="open-nb" data-endpoint="${esc(claim.endpoint)}">${ICONS.external} ${esc(t(l, 'action.openNotebook'))}</button>
            <button class="cm-btn cm-btn--danger" data-act="stop-one" data-target="${esc(claim.sessionName)}">${esc(t(l, 'action.stopNow'))}</button>
          </div>
        </div>
      </div>`)
    }
    if (state.status === 'error') {
      alerts.push(`<div class="cm-callout" data-health="critical">
        <div class="cm-callout-icon">${ICONS.alert}</div>
        <div>
          <div class="cm-callout-title">${esc(t(l, 'alert.errorTitle'))}</div>
          <div class="cm-callout-body">${esc(state.error ?? '')}${state.errorKind === 'auth' ? `<br/>${esc(t(l, 'alert.authHint'))}` : ''}</div>
        </div>
      </div>`)
    } else {
      if (rate > 0) {
        alerts.push(`<div class="cm-callout" data-health="${rate >= 5 ? 'strained' : 'busy'}">
          <div class="cm-callout-icon">${ICONS.zap}</div>
          <div>
            <div class="cm-callout-title">${esc(t(l, 'alert.burningTitle'))}</div>
            <div class="cm-callout-body">${esc(t(l, 'alert.burningBody', { count: state.activeAssignments, rate: rate.toFixed(2) }))}</div>
          </div>
        </div>`)
      }
      if (balance !== null && balance < state.settings.lowBalanceThreshold) {
        alerts.push(`<div class="cm-callout" data-health="critical">
          <div class="cm-callout-icon">${ICONS.alert}</div>
          <div>
            <div class="cm-callout-title">${esc(t(l, 'alert.lowTitle'))}</div>
            <div class="cm-callout-body">${esc(t(l, 'alert.lowBody', { balance: balance.toFixed(2), threshold: state.settings.lowBalanceThreshold }))}</div>
          </div>
        </div>`)
      }
      if (expiry && expiry.soonestDaysLeft <= 14) {
        alerts.push(`<div class="cm-callout" data-health="strained">
          <div class="cm-callout-icon">${ICONS.alert}</div>
          <div>
            <div class="cm-callout-title">${esc(t(l, 'alert.expiringTitle'))}</div>
            <div class="cm-callout-body">${esc(t(l, 'alert.expiringBody', { cu: expiry.soonestCu.toFixed(1), date: formatShortDate(expiry.soonestExpiresAt), days: expiry.soonestDaysLeft }))}</div>
          </div>
        </div>`)
      }
    }

    const tabBody =
      activeTab === 'trend'
        ? renderTrend(l)
        : activeTab === 'settings'
          ? renderSettings(l)
          : renderOverview(l, expiry)

    const prevScroll = root.scrollTop
    root.innerHTML = `
      <header class="cm-header" data-health="${health}">
        <div class="cm-title-wrap">
          <h1 class="cm-title">${esc(t(l, 'app.title'))}</h1>
          <span class="cm-status-pill ${rate > 0 ? 'cm-status-pill--pulse' : ''}">
            <span class="cm-dot"></span>
            <span class="cm-pips" aria-hidden="true"><span></span><span></span><span></span><span></span></span>
            <span>${esc(t(l, `status.${health}`))}</span>
          </span>
        </div>
        <div class="cm-header-actions">
          <span class="cm-sync-text" data-sync-label>${esc(syncLabel)}</span>
          <button class="cm-icon-btn ${busyAction === 'refresh' || state.refreshing ? 'cm-icon-btn--spin' : ''}" data-act="refresh" title="${esc(t(l, 'action.refresh'))}" ${busyAction ? 'disabled' : ''}>${ICONS.refresh}</button>
          <button class="cm-icon-btn" data-act="open-web" title="${esc(t(l, 'action.openWeb'))}">${ICONS.external}</button>
        </div>
      </header>

      ${alerts.join('')}

      <section class="cm-hero" data-health="${health}">
        <div class="cm-hero-top">
          <div>
            <div class="cm-hero-label">${esc(t(l, 'hero.balance'))}</div>
            <div class="cm-hero-balance">
              <span class="cm-hero-val cm-num" ${balance !== null ? `data-count-key="balance" data-count-to="${balance.toFixed(2)}" data-decimals="2"` : ''}>${balance === null ? '--' : balance.toFixed(2)}</span>
              <span class="cm-hero-unit">CU</span>
            </div>
          </div>
          <div class="cm-rate-chip cm-num">
            ${rate > 0 ? ICONS.zap : ''}
            <span>${esc(rate > 0 ? t(l, 'hero.rateBurning', { rate: rate.toFixed(2) }) : t(l, 'hero.rateIdle'))}</span>
          </div>
        </div>

        <div class="cm-hero-spark-wrap" data-chart="spark">
          ${spark.svg}
          <div class="cm-chart-crosshair" hidden></div>
          <div class="cm-chart-tip" hidden></div>
        </div>

        <div class="cm-cap-bar"><div class="cm-cap-fill" style="width:${capPct}%"></div></div>

        <div class="cm-hero-foot">
          <div>
            <div class="cm-mini-stat-label">${esc(t(l, 'hero.runway'))}</div>
            <div class="cm-mini-stat-val cm-num" title="${esc(runwaySub)}">${esc(runwayText)}</div>
          </div>
          <div>
            <div class="cm-mini-stat-label">${esc(t(l, 'hero.active'))}</div>
            <div class="cm-mini-stat-val cm-num" data-count-key="active" data-count-to="${state.activeAssignments}" data-decimals="0">${state.activeAssignments}</div>
          </div>
          <div>
            <div class="cm-mini-stat-label">${esc(expiry ? t(l, 'expiry.expires') : t(l, 'hero.capProgress', { pct: capPct, cap: rollingCap }))}</div>
            <div class="cm-mini-stat-val cm-num">${esc(expiry ? t(l, 'hero.soonestExpiry', { days: expiry.soonestDaysLeft }) : `${capPct}%`)}</div>
          </div>
        </div>
      </section>

      <nav class="cm-tabs" role="tablist" aria-label="Colab Monitor tabs">
        <div class="cm-tab-thumb"></div>
        <button class="cm-tab-btn" role="tab" data-tab="overview" aria-selected="${activeTab === 'overview'}">${esc(t(l, 'tab.overview'))}</button>
        <button class="cm-tab-btn" role="tab" data-tab="trend" aria-selected="${activeTab === 'trend'}">${esc(t(l, 'tab.trend'))}</button>
        <button class="cm-tab-btn" role="tab" data-tab="settings" aria-selected="${activeTab === 'settings'}">${esc(t(l, 'tab.settings'))}</button>
      </nav>

      ${tabBody}
      ${toastText ? `<div class="cm-toast">${esc(toastText)}</div>` : ''}
    `
    root.scrollTop = prevScroll

    const tabBar = root.querySelector('.cm-tabs')
    const activeBtn = root.querySelector(`.cm-tab-btn[data-tab="${activeTab}"]`)
    updateTabIndicator(tabBar, activeBtn, instantTabs)
    animateNumbers(root, prefersReduced())
  }

  function handleChartMove(e) {
    const wrap = e.target.closest?.('[data-chart]')
    if (!wrap) return
    const pts = wrap.getAttribute('data-chart') === 'trend' ? trendPoints : sparkPoints
    if (!pts || pts.length === 0) return
    const rect = wrap.getBoundingClientRect()
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1)))
    const idx = Math.min(pts.length - 1, Math.round(relX * (pts.length - 1)))
    const pt = pts[idx]
    const cross = wrap.querySelector('.cm-chart-crosshair')
    const tip = wrap.querySelector('.cm-chart-tip')
    if (!cross || !tip) return
    const pctX = (relX * 100).toFixed(1)
    cross.style.left = `${pctX}%`
    cross.hidden = false
    tip.style.left = `${Math.max(14, Math.min(86, Number(pctX)))}%`
    tip.textContent = `${pt.balance.toFixed(2)} CU · ${formatRelativeTime(lang(), pt.at)}`
    tip.hidden = false
  }

  function handleChartLeave(e) {
    const wrap = e.target.closest?.('[data-chart]')
    if (!wrap) return
    const cross = wrap.querySelector('.cm-chart-crosshair')
    const tip = wrap.querySelector('.cm-chart-tip')
    if (cross) cross.hidden = true
    if (tip) tip.hidden = true
  }

  root.addEventListener('click', (e) => {
    const tabBtn = e.target.closest?.('[data-tab]')
    if (tabBtn) {
      const next = tabBtn.getAttribute('data-tab')
      if (next && next !== activeTab) {
        activeTab = next
        render(false)
      }
      return
    }
    const actEl = e.target.closest?.('[data-act]')
    if (!actEl) return
    const act = actEl.getAttribute('data-act')
    if (act === 'refresh') void doRefresh()
    else if (act === 'open-web') void openExternal('https://colab.research.google.com/')
    else if (act === 'open-nb') {
      const ep = actEl.getAttribute('data-endpoint') ?? ''
      if (ep) {
        void openExternal(buildNotebookUrl(ep))
        if (state?.pendingClaim?.endpoint === ep) void doClaimSession(ep)
      }
    } else if (act === 'claim-keep') void doClaimSession(actEl.getAttribute('data-endpoint') ?? '')
    else if (act === 'stop-one') void doStopOne(actEl.getAttribute('data-target') ?? '')
    else if (act === 'ask-stop-all') {
      confirmStopAll = true
      render(true)
    } else if (act === 'cancel-stop-all') {
      confirmStopAll = false
      render(true)
    } else if (act === 'confirm-stop-all') void doStopAll()
    else if (act === 'clear-history') void doClearHistory()
    else if (act === 'clear-avail') void doClearAvailability()
    else if (act === 'copy') void copyText(actEl.getAttribute('data-copy') ?? '')
    else if (act === 'toggle-gpu') {
      const id = actEl.getAttribute('data-gpu')
      expandedGpu = expandedGpu === id ? null : id
      render(true)
    } else if (act === 'toggle-tier') {
      const id = actEl.getAttribute('data-tier')
      if (!id) return
      if (selectedTiers.includes(id)) {
        if (selectedTiers.length > 1) selectedTiers = selectedTiers.filter((x) => x !== id)
      } else {
        selectedTiers = [...selectedTiers, id]
      }
      render(true)
    } else if (act === 'launch-once') void doLaunch('once')
    else if (act === 'launch-waitlist') void doLaunch('waitlist')
    else if (act === 'launch-tier') {
      const id = actEl.getAttribute('data-tier')
      if (id) void doLaunch('once', [id])
    } else if (act === 'cancel-waitlist') void doCancelWaitlist()
  })

  root.addEventListener('change', (e) => {
    const presetEl = e.target.closest?.('[data-launch-preset]')
    if (presetEl) {
      const p = presetEl.value
      selectedPreset = p
      selectedTiers = [...(LAUNCH_PRESETS[p] ?? LAUNCH_PRESETS['best-gpu'])]
      render(true)
      return
    }
    const hmEl = e.target.closest?.('[data-hm-filter]')
    if (hmEl) {
      heatmapFilter = hmEl.value
      render(true)
      return
    }
    const el = e.target.closest?.('[data-setting]')
    if (!el) return
    const key = el.getAttribute('data-setting')
    if (!key) return
    if (el.type === 'checkbox') {
      void doPatchSettings({ [key]: Boolean(el.checked) })
    } else if (key === 'language') {
      void doPatchSettings({ language: el.value })
    } else {
      void doPatchSettings({ [key]: Number(el.value) })
    }
  })

  root.addEventListener('pointermove', handleChartMove)
  root.addEventListener('pointerleave', handleChartLeave, true)

  const tickTimer = isPreview
    ? 0
    : setInterval(() => {
        const lbl = root.querySelector('[data-sync-label]')
        if (lbl && state?.lastUpdated && !state.refreshing && busyAction !== 'refresh') {
          lbl.textContent = t(lang(), 'sync.updated', { time: formatRelativeTime(lang(), state.lastUpdated) })
        }
        const waitSub = root.querySelector('[data-wait-sub]')
        if (waitSub && state?.waitlist?.active && state.waitlist.nextRetryAt && !state.waitlist.tryingTier) {
          const sec = Math.max(0, Math.ceil((state.waitlist.nextRetryAt - Date.now()) / 1000))
          waitSub.textContent = t(lang(), 'launch.waitNext', {
            sec,
            msg: state.waitlist.lastMessage ?? ''
          })
        }
      }, 5000)

  render(true)
  if (typeof options.initialScroll === 'number' && options.initialScroll > 0) {
    root.scrollTop = options.initialScroll
  }

  return {
    setState(nextState) {
      state = nextState
      render(true)
    },
    setLocale(nextLocale) {
      orcaLocale = nextLocale
      render(true)
    },
    destroy() {
      if (tickTimer) clearInterval(tickTimer)
      if (toastTimer) clearTimeout(toastTimer)
    }
  }
}
